import express, {
    Router,
    type ErrorRequestHandler,
} from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { uploadImage } from "./uploads.controller.js";
import {
    ALLOWED_IMAGE_MIME_TYPES,
    MAX_IMAGE_BYTES,
} from "./uploads.service.js";

const uploadsRouter = Router();

uploadsRouter.post(
    "/image",
    authenticate,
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
