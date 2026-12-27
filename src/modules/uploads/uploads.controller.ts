import type { Request, Response } from "express";
import {
    ALLOWED_IMAGE_MIME_TYPES,
    MAX_IMAGE_BYTES,
    UploadError,
    uploadImageToImgbb,
    validateImageUpload,
} from "./uploads.service.js";

export async function uploadImage(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const contentType =
            req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ??
            "";
        const isAllowedType = (
            ALLOWED_IMAGE_MIME_TYPES as readonly string[]
        ).includes(contentType);

        if (!isAllowedType) {
            res.status(415).json({
                success: false,
                message: "Unsupported image type. Use JPG, PNG, or WEBP.",
            });
            return;
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            res.status(400).json({
                success: false,
                message: "No image file was provided.",
            });
            return;
        }

        if (req.body.length > MAX_IMAGE_BYTES) {
            res.status(413).json({
                success: false,
                message: "Image must be 5 MB or smaller.",
            });
            return;
        }

        const detectedMimeType = validateImageUpload(
            req.body,
            contentType
        );
        const uploadedImage = await uploadImageToImgbb(
            req.body,
            detectedMimeType
        );

        res.status(201).json({
            success: true,
            message: "Image uploaded successfully",
            data: uploadedImage,
        });
    } catch (error) {
        if (error instanceof UploadError) {
            res.status(error.statusCode).json({
                success: false,
                code: error.code,
                message: error.message,
            });
            return;
        }

        console.error(error);
        res.status(500).json({
            success: false,
            message: "Failed to upload image",
        });
    }
}
