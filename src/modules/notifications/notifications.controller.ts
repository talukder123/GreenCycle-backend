import type { Request, Response } from "express";
import * as notificationService from "./notifications.service.js";

type NotificationIdParams = {
    notificationId: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid notification ID",
    "Invalid page number",
    "Limit must be between 1 and 100",
]);

function handleNotificationError(
    error: unknown,
    res: Response,
    fallbackMessage: string
): void {
    if (error instanceof Error) {
        if (error.message === "Authentication is required.") {
            res.status(401).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (BAD_REQUEST_MESSAGES.has(error.message)) {
            res.status(400).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (error.message === "Notification not found") {
            res.status(404).json({
                success: false,
                message: error.message,
            });
            return;
        }
    }

    console.error(error);
    res.status(500).json({
        success: false,
        message: fallbackMessage,
    });
}

export async function getMyNotifications(
    req: Request,
    res: Response
): Promise<void> {
    try {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Authentication is required.",
            });
            return;
        }

        const result = await notificationService.getMyNotifications(
            req.user.id,
            req.query
        );

        res.status(200).json({
            success: true,
            message: "Notifications retrieved successfully",
            data: result,
        });
    } catch (error) {
        handleNotificationError(
            error,
            res,
            "Failed to retrieve notifications"
        );
    }
}

export async function getUnreadNotificationCount(
    req: Request,
    res: Response
): Promise<void> {
    try {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Authentication is required.",
            });
            return;
        }

        const unreadCount =
            await notificationService.getUnreadNotificationCount(
                req.user.id
            );

        res.status(200).json({
            success: true,
            message: "Unread notification count retrieved successfully",
            data: { unreadCount },
        });
    } catch (error) {
        handleNotificationError(
            error,
            res,
            "Failed to retrieve unread notification count"
        );
    }
}

export async function markNotificationRead(
    req: Request<NotificationIdParams>,
    res: Response
): Promise<void> {
    try {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Authentication is required.",
            });
            return;
        }

        const notification =
            await notificationService.markNotificationRead(
                req.params.notificationId,
                req.user.id
            );

        res.status(200).json({
            success: true,
            message: "Notification marked as read",
            data: notification,
        });
    } catch (error) {
        handleNotificationError(
            error,
            res,
            "Failed to update notification"
        );
    }
}

export async function markAllNotificationsRead(
    req: Request,
    res: Response
): Promise<void> {
    try {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Authentication is required.",
            });
            return;
        }

        const updatedCount =
            await notificationService.markAllNotificationsRead(
                req.user.id
            );

        res.status(200).json({
            success: true,
            message: "Notifications marked as read",
            data: { updatedCount },
        });
    } catch (error) {
        handleNotificationError(
            error,
            res,
            "Failed to update notifications"
        );
    }
}

export async function deleteNotification(
    req: Request<NotificationIdParams>,
    res: Response
): Promise<void> {
    try {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Authentication is required.",
            });
            return;
        }

        await notificationService.deleteNotification(
            req.params.notificationId,
            req.user.id
        );

        res.status(200).json({
            success: true,
            message: "Notification deleted successfully",
        });
    } catch (error) {
        handleNotificationError(
            error,
            res,
            "Failed to delete notification"
        );
    }
}
