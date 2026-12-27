import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import {
    deleteNotification,
    getMyNotifications,
    getUnreadNotificationCount,
    markAllNotificationsRead,
    markNotificationRead,
} from "./notifications.controller.js";

const notificationsRouter = Router();

notificationsRouter.get("/", authenticate, getMyNotifications);
notificationsRouter.get(
    "/unread-count",
    authenticate,
    getUnreadNotificationCount
);
notificationsRouter.patch(
    "/read-all",
    authenticate,
    markAllNotificationsRead
);
notificationsRouter.patch(
    "/:notificationId/read",
    authenticate,
    markNotificationRead
);
notificationsRouter.delete(
    "/:notificationId",
    authenticate,
    deleteNotification
);

export default notificationsRouter;
