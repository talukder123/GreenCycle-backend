import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export const NOTIFICATION_TYPES = [
    "REQUEST_CREATED",
    "REQUEST_APPROVED",
    "REQUEST_REJECTED",
    "REQUEST_ASSIGNED",
    "REQUEST_REASSIGNED",
    "PICKUP_SCHEDULED",
    "WASTE_COLLECTED",
    "PAYMENT_COMPLETED",
    "RECYCLING_COMPLETED",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationDocument {
    _id: ObjectId;
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    relatedRequestId: ObjectId | null;
    isRead: boolean;
    createdAt: Date;
    dedupeKey?: string | null;
}

export type NotificationDto = {
    notificationId: string;
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    relatedRequestId: string | null;
    isRead: boolean;
    createdAt: Date;
};

export type NotificationListResult = {
    items: NotificationDto[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
};

export type CreateNotificationInput = {
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    relatedRequestId?: ObjectId | null;
};

export const notifications: Collection<NotificationDocument> =
    db.collection<NotificationDocument>("notifications");

export async function ensureNotificationIndexes(): Promise<void> {
    await Promise.all([
        notifications.createIndex(
            { userId: 1, isRead: 1, createdAt: -1 }
        ),
        notifications.createIndex(
            { dedupeKey: 1 },
            {
                unique: true,
                partialFilterExpression: {
                    dedupeKey: { $type: "string" },
                },
                name: "notifications_dedupe_key_unique",
            }
        ),
    ]);
}
