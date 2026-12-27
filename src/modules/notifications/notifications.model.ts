import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export const NOTIFICATION_TYPES = [
    "REQUEST_APPROVED",
    "REQUEST_REJECTED",
    "REQUEST_ASSIGNED",
    "REQUEST_REASSIGNED",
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
    await notifications.createIndex(
        { userId: 1, isRead: 1, createdAt: -1 }
    );
}
