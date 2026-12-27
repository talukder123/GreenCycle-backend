import type { Request, Response } from "express";
import * as recyclingService from "./recycling.service.js";
import type { SaveRecyclingInput } from "./recycling.model.js";

type RequestIdParams = {
    requestId: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid request ID",
    "At least one recycling item is required",
    "Too many recycling items provided",
    "Invalid recycling item",
    "Invalid category ID",
    "Duplicate categories are not allowed",
    "Selected category is not part of this request",
    "Recyclable weight must be a non-negative number",
    "Non-recyclable weight must be a non-negative number",
    "Recycling weight must not exceed 10000 kg",
    "Recyclable and non-recyclable weights must equal actual collected weight",
    "Recycling centre must be a string",
    "Recycling centre is too long",
    "Invalid recycling center ID",
    "Selected recycling center is invalid or inactive",
    "Processing notes must be a string",
    "Processing notes are too long",
    "Invalid page number",
    "Limit must be between 1 and 50",
    "Invalid processing status filter",
    "Invalid search filter",
    "Search term is too long",
    "Invalid sort field",
    "Invalid sort order",
]);

const CONFLICT_MESSAGES = new Set([
    "Request is not eligible for recycling",
    "Request is not eligible for completion",
    "Request is already completed",
    "One or more categories have already been processed",
    "Recycling records changed concurrently. Please refresh and try again.",
    "Request has no recorded actual collected weight",
    "All request categories must be processed before completing",
    "Request status changed. Please try again.",
]);

function handleRecyclingError(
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

        if (error.message === "Request not found") {
            res.status(404).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (CONFLICT_MESSAGES.has(error.message)) {
            res.status(409).json({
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

export async function getEligibleRecyclingRequests(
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

        const requests = await recyclingService.getEligibleRecyclingRequests(
            req.user.id,
            req.query
        );

        res.status(200).json({
            success: true,
            message: "Recycling work retrieved successfully",
            data: requests,
        });
    } catch (error) {
        handleRecyclingError(
            error,
            res,
            "Failed to retrieve recycling work"
        );
    }
}

export async function getRecyclingRequestById(
    req: Request<RequestIdParams>,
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

        const request = await recyclingService.getRecyclingRequestById(
            req.params.requestId,
            req.user.id
        );

        res.status(200).json({
            success: true,
            message: "Recycling request retrieved successfully",
            data: request,
        });
    } catch (error) {
        handleRecyclingError(
            error,
            res,
            "Failed to retrieve recycling request"
        );
    }
}

export async function saveRecyclingRecords(
    req: Request<RequestIdParams, unknown, SaveRecyclingInput>,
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

        const request = await recyclingService.saveRecyclingRecords(
            req.params.requestId,
            req.user.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Recycling records saved successfully",
            data: request,
        });
    } catch (error) {
        handleRecyclingError(
            error,
            res,
            "Failed to save recycling records"
        );
    }
}

export async function completeRecyclingRequest(
    req: Request<RequestIdParams>,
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

        const request = await recyclingService.completeRecyclingRequest(
            req.params.requestId,
            req.user.id
        );

        res.status(200).json({
            success: true,
            message: "Recycling completed successfully",
            data: request,
        });
    } catch (error) {
        handleRecyclingError(error, res, "Failed to complete recycling");
    }
}
