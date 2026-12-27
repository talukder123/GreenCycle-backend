import type { Request, Response } from "express";
import * as recyclingCenterService from "./recyclingCenters.service.js";
import type {
    CreateRecyclingCenterInput,
    UpdateRecyclingCenterInput,
    UpdateRecyclingCenterStatusInput,
} from "./recyclingCenters.model.js";

type RecyclingCenterIdParams = {
    id: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid recycling center ID",
    "Recycling center name is required",
    "Location is required",
    "Description is required",
    "Recycling center name must be 100 characters or fewer",
    "Location must be 200 characters or fewer",
    "Description must be 1000 characters or fewer",
    "A recycling center with this name already exists",
    "isActive must be a boolean",
    "No fields provided for update",
    "Invalid page number",
    "Limit must be between 1 and 50",
    "Invalid recycling center status filter",
    "Invalid search filter",
    "Search term is too long",
    "Invalid sort field",
    "Invalid sort order",
]);

function handleRecyclingCenterError(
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

        if (error.message === "Recycling center not found") {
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

export async function getAllRecyclingCenters(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const centers = await recyclingCenterService.getAllRecyclingCenters(
            req.query
        );

        res.status(200).json({
            success: true,
            message: "Recycling centers retrieved successfully",
            data: centers,
        });
    } catch (error) {
        handleRecyclingCenterError(
            error,
            res,
            "Failed to retrieve recycling centers"
        );
    }
}

export async function getActiveRecyclingCenters(
    _req: Request,
    res: Response
): Promise<void> {
    try {
        const centers = await recyclingCenterService.getActiveRecyclingCenters();

        res.status(200).json({
            success: true,
            message: "Active recycling centers retrieved successfully",
            data: centers,
        });
    } catch (error) {
        handleRecyclingCenterError(
            error,
            res,
            "Failed to retrieve active recycling centers"
        );
    }
}

export async function getRecyclingCenterById(
    req: Request<RecyclingCenterIdParams>,
    res: Response
): Promise<void> {
    try {
        const center = await recyclingCenterService.getRecyclingCenterById(
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: "Recycling center retrieved successfully",
            data: center,
        });
    } catch (error) {
        handleRecyclingCenterError(
            error,
            res,
            "Failed to retrieve recycling center"
        );
    }
}

export async function createRecyclingCenter(
    req: Request<Record<string, never>, unknown, CreateRecyclingCenterInput>,
    res: Response
): Promise<void> {
    try {
        const center = await recyclingCenterService.createRecyclingCenter(
            req.body
        );

        res.status(201).json({
            success: true,
            message: "Recycling center created successfully",
            data: center,
        });
    } catch (error) {
        handleRecyclingCenterError(
            error,
            res,
            "Failed to create recycling center"
        );
    }
}

export async function updateRecyclingCenter(
    req: Request<
        RecyclingCenterIdParams,
        unknown,
        UpdateRecyclingCenterInput
    >,
    res: Response
): Promise<void> {
    try {
        const center = await recyclingCenterService.updateRecyclingCenter(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Recycling center updated successfully",
            data: center,
        });
    } catch (error) {
        handleRecyclingCenterError(
            error,
            res,
            "Failed to update recycling center"
        );
    }
}

export async function updateRecyclingCenterStatus(
    req: Request<
        RecyclingCenterIdParams,
        unknown,
        UpdateRecyclingCenterStatusInput
    >,
    res: Response
): Promise<void> {
    try {
        const center = await recyclingCenterService.updateRecyclingCenterStatus(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Recycling center status updated successfully",
            data: center,
        });
    } catch (error) {
        handleRecyclingCenterError(
            error,
            res,
            "Failed to update recycling center status"
        );
    }
}
