import type { Request, Response } from "express";
import * as userService from "./users.service.js";
import type { UpdateOwnProfileInput } from "./users.model.js";

type UserIdParams = {
    userId: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid user ID",
    "Full name is required.",
    "Full name must be between 2 and 100 characters.",
    "Enter a valid phone number (10-15 digits).",
    "Profile image must be a valid uploaded image URL.",
    "Profile image URL is too long.",
    "Protected account fields cannot be updated",
    "No valid fields provided for update",
]);

function handleUserError(
    error: unknown,
    res: Response,
    fallbackMessage: string
): void {
    if (error instanceof Error) {
        if (BAD_REQUEST_MESSAGES.has(error.message)) {
            res.status(400).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (error.message === "User not found") {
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

export async function getOwnProfile(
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

        const profile = await userService.getOwnProfile(req.user.id);

        res.status(200).json({
            success: true,
            message: "Profile retrieved successfully",
            data: profile,
        });
    } catch (error) {
        handleUserError(error, res, "Failed to retrieve profile");
    }
}

export async function updateOwnProfile(
    req: Request<Record<string, never>, unknown, UpdateOwnProfileInput>,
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

        const profile = await userService.updateOwnProfile(
            req.user.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            data: profile,
        });
    } catch (error) {
        handleUserError(error, res, "Failed to update profile");
    }
}

export async function getUserById(
    req: Request<UserIdParams>,
    res: Response
): Promise<void> {
    try {
        const profile = await userService.getUserById(req.params.userId);

        res.status(200).json({
            success: true,
            message: "User retrieved successfully",
            data: profile,
        });
    } catch (error) {
        handleUserError(error, res, "Failed to retrieve user");
    }
}
