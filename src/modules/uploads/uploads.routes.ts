import express, {
    Router,
    type ErrorRequestHandler,
    type RequestHandler,
} from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { uploadImage } from "./uploads.controller.js";
import {
    ALLOWED_IMAGE_MIME_TYPES,
    MAX_IMAGE_BYTES,
} from "./uploads.service.js";

export const UPLOAD_RATE_LIMIT_WINDOW_MS = 60_000;
export const UPLOAD_RATE_LIMIT_MAX_REQUESTS = 10;

type UploadRateLimitEntry = {
    count: number;
    resetAt: number;
};

const uploadRateLimitEntries = new Map<string, UploadRateLimitEntry>();
let lastUploadRateLimitCleanupAt = 0;

export const uploadRateLimitMiddleware: RequestHandler = (
    req,
    res,
    next
) => {
    const userId = req.user?.id;

    if (!userId) {
        res.status(401).json({
            success: false,
            message: "Authentication is required.",
        });
        return;
    }

    const now = Date.now();

    if (now - lastUploadRateLimitCleanupAt >= UPLOAD_RATE_LIMIT_WINDOW_MS) {
        for (const [key, entry] of uploadRateLimitEntries) {
            if (entry.resetAt <= now) {
                uploadRateLimitEntries.delete(key);
            }
        }
        lastUploadRateLimitCleanupAt = now;
    }

    const existingEntry = uploadRateLimitEntries.get(userId);

    if (!existingEntry || existingEntry.resetAt <= now) {
        uploadRateLimitEntries.set(userId, {
            count: 1,
            resetAt: now + UPLOAD_RATE_LIMIT_WINDOW_MS,
        });
        next();
        return;
    }

    if (existingEntry.count >= UPLOAD_RATE_LIMIT_MAX_REQUESTS) {
        const retryAfterSeconds = Math.max(
            1,
            Math.ceil((existingEntry.resetAt - now) / 1000)
        );

        res.setHeader("Retry-After", String(retryAfterSeconds));
        res.status(429).json({
            success: false,
            message: "Too many image uploads. Please try again later.",
        });
        return;
    }

    existingEntry.count += 1;
    next();
};

const uploadsRouter = Router();

uploadsRouter.post(
    "/image",
    authenticate,
    uploadRateLimitMiddleware,
    express.raw({
        type: [...ALLOWED_IMAGE_MIME_TYPES],
        limit: MAX_IMAGE_BYTES,
    }),
    uploadImage
);

const uploadErrorHandler: ErrorRequestHandler = (
    error,
    _req,
    res,
    _next
) => {
    if (
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        (error as { type?: unknown }).type === "entity.too.large"
    ) {
        res.status(413).json({
            success: false,
            message: "Image must be 5 MB or smaller.",
        });
        return;
    }

    console.error(error);
    res.status(500).json({
        success: false,
        message: "Failed to upload image",
    });
};

uploadsRouter.use(uploadErrorHandler);

export default uploadsRouter;
