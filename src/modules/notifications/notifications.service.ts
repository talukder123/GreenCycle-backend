import { MongoServerError, ObjectId } from "mongodb";
import {
    notifications,
    type CreateNotificationInput,
    type NotificationDocument,
    type NotificationDto,
    type NotificationListResult,
} from "./notifications.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;
const CREATE_RETRY_ATTEMPTS = 3;
const CREATE_RETRY_BASE_DELAY_MS = 100;

type NotificationQuery = Record<string, unknown>;

function normalizeQuery(rawQuery: unknown): NotificationQuery {
    return rawQuery &&
        typeof rawQuery === "object" &&
        !Array.isArray(rawQuery)
        ? (rawQuery as NotificationQuery)
        : {};
}

function parseNotificationId(value: string): ObjectId {
    if (
        typeof value !== "string" ||
        !OBJECT_ID_PATTERN.test(value.trim())
    ) {
        throw new Error("Invalid notification ID");
    }

    return new ObjectId(value.trim());
}

function parsePagination(query: NotificationQuery): {
    page: number;
    limit: number;
} {
    const rawPage = query.page;
    const rawLimit = query.limit;
    let page = 1;
    let limit = DEFAULT_PAGE_LIMIT;

    if (rawPage !== undefined && rawPage !== "") {
        if (typeof rawPage !== "string" || !/^\d+$/.test(rawPage)) {
            throw new Error("Invalid page number");
        }

        page = Number(rawPage);

        if (page < 1) {
            throw new Error("Invalid page number");
        }
    }

    if (rawLimit !== undefined && rawLimit !== "") {
        if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
            throw new Error("Limit must be between 1 and 100");
        }

        limit = Number(rawLimit);

        if (limit < 1 || limit > MAX_PAGE_LIMIT) {
            throw new Error("Limit must be between 1 and 100");
        }
    }

    return { page, limit };
}

function toNotificationDto(
    notification: NotificationDocument
): NotificationDto {
    return {
        notificationId: notification._id.toHexString(),
        userId: notification.userId,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        relatedRequestId:
            notification.relatedRequestId !== null &&
            notification.relatedRequestId !== undefined
                ? notification.relatedRequestId.toHexString()
                : null,
        isRead: notification.isRead === true,
        createdAt: notification.createdAt,
    };
}

function isDuplicateKeyError(error: unknown): boolean {
    return (
        error instanceof MongoServerError && error.code === 11000
    );
}

function buildNotificationDedupeKey(
    input: CreateNotificationInput
): string {
    const relatedRequestKey =
        input.relatedRequestId !== undefined &&
        input.relatedRequestId !== null
            ? input.relatedRequestId.toHexString()
            : "none";

    return `${input.userId}::${input.type}::${relatedRequestKey}`;
}

function delay(durationMs: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, durationMs);
    });
}

async function upsertNotification(
    input: CreateNotificationInput,
    createdAt: Date
): Promise<void> {
    const relatedRequestId = input.relatedRequestId ?? null;
    const existingNotification = await notifications.findOne(
        {
            userId: input.userId,
            type: input.type,
            relatedRequestId,
        },
        { projection: { _id: 1 } }
    );

    if (existingNotification) {
        return;
    }

    const dedupeKey = buildNotificationDedupeKey(input);
    const document: NotificationDocument = {
        _id: new ObjectId(),
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        relatedRequestId,
        isRead: false,
        createdAt,
        dedupeKey,
    };

    try {
        await notifications.updateOne(
            { dedupeKey },
            { $setOnInsert: document },
            { upsert: true }
        );
    } catch (error) {
        if (isDuplicateKeyError(error)) {
            return;
        }

        throw error;
    }
}

export async function createNotifications(
    inputs: CreateNotificationInput[]
): Promise<void> {
    if (!Array.isArray(inputs) || inputs.length === 0) {
        return;
    }

    let lastError: unknown;

    for (
        let attempt = 0;
        attempt < CREATE_RETRY_ATTEMPTS;
        attempt += 1
    ) {
        try {
            const createdAt = new Date();

            await Promise.all(
                inputs.map((input) =>
                    upsertNotification(input, createdAt)
                )
            );
            return;
        } catch (error) {
            lastError = error;

            if (attempt < CREATE_RETRY_ATTEMPTS - 1) {
                await delay(
                    CREATE_RETRY_BASE_DELAY_MS * 2 ** attempt
                );
            }
        }
    }

    throw lastError instanceof Error
        ? lastError
        : new Error("Failed to create notifications");
}

export async function getMyNotifications(
    userId: string,
    rawQuery: unknown
): Promise<NotificationListResult> {
    if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new Error("Authentication is required.");
    }

    const query = normalizeQuery(rawQuery);
    const { page, limit } = parsePagination(query);
    const filter = { userId };

    const [items, totalItems] = await Promise.all([
        notifications
            .find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        notifications.countDocuments(filter),
    ]);

    return {
        items: items.map(toNotificationDto),
        page,
        limit,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
    };
}

export async function getUnreadNotificationCount(
    userId: string
): Promise<number> {
    if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new Error("Authentication is required.");
    }

    return notifications.countDocuments({
        userId,
        isRead: false,
    });
}

export async function markNotificationRead(
    notificationId: string,
    userId: string
): Promise<NotificationDto> {
    const objectId = parseNotificationId(notificationId);
    const updated = await notifications.findOneAndUpdate(
        { _id: objectId, userId },
        { $set: { isRead: true } },
        { returnDocument: "after" }
    );

    if (!updated) {
        throw new Error("Notification not found");
    }

    return toNotificationDto(updated);
}

export async function markAllNotificationsRead(
    userId: string
): Promise<number> {
    if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new Error("Authentication is required.");
    }

    const result = await notifications.updateMany(
        { userId, isRead: false },
        { $set: { isRead: true } }
    );

    return result.modifiedCount;
}

export async function deleteNotification(
    notificationId: string,
    userId: string
): Promise<void> {
    const objectId = parseNotificationId(notificationId);
    const result = await notifications.deleteOne({
        _id: objectId,
        userId,
    });

    if (result.deletedCount === 0) {
        throw new Error("Notification not found");
    }
}
