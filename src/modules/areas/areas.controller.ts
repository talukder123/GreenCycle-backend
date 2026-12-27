import type { Request, Response } from "express";
import * as areaService from "./areas.service.js";
import type {
    CreateAreaInput,
    UpdateAreaInput,
    UpdateAreaStatusInput,
} from "./areas.model.js";

type AreaIdParams = {
    id: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid area ID",
    "Area name is required",
    "City is required",
    "Description is required",
    "isActive must be a boolean",
    "No fields provided for update",
    "Invalid page number",
    "Limit must be between 1 and 50",
    "Invalid area status filter",
    "Invalid search filter",
    "Search term is too long",
    "Invalid sort field",
    "Invalid sort order",
]);

function handleAreaError(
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

        if (error.message === "Area not found") {
            res.status(404).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (
            error.message === "An area with this name and city already exists" ||
            error.message ===
                "Area is referenced by existing collection requests"
        ) {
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

export async function getAllAreas(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const allAreas = await areaService.getAllAreas(req.query);

        res.status(200).json({
            success: true,
            message: "Areas retrieved successfully",
            data: allAreas,
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to retrieve areas");
    }
}

export async function getActiveAreas(
    _req: Request,
    res: Response
): Promise<void> {
    try {
        const activeAreas = await areaService.getActiveAreas();

        res.status(200).json({
            success: true,
            message: "Active areas retrieved successfully",
            data: activeAreas,
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to retrieve active areas");
    }
}

export async function getAreaById(
    req: Request<AreaIdParams>,
    res: Response
): Promise<void> {
    try {
        const area = await areaService.getAreaById(req.params.id);

        res.status(200).json({
            success: true,
            message: "Area retrieved successfully",
            data: area,
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to retrieve area");
    }
}

export async function createArea(
    req: Request<Record<string, never>, unknown, CreateAreaInput>,
    res: Response
): Promise<void> {
    try {
        const area = await areaService.createArea(req.body);

        res.status(201).json({
            success: true,
            message: "Area created successfully",
            data: area,
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to create area");
    }
}

export async function updateArea(
    req: Request<AreaIdParams, unknown, UpdateAreaInput>,
    res: Response
): Promise<void> {
    try {
        const area = await areaService.updateArea(req.params.id, req.body);

        res.status(200).json({
            success: true,
            message: "Area updated successfully",
            data: area,
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to update area");
    }
}

export async function updateAreaStatus(
    req: Request<AreaIdParams, unknown, UpdateAreaStatusInput>,
    res: Response
): Promise<void> {
    try {
        const area = await areaService.updateAreaStatus(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Area status updated successfully",
            data: area,
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to update area status");
    }
}

export async function deleteArea(
    req: Request<AreaIdParams>,
    res: Response
): Promise<void> {
    try {
        await areaService.deleteArea(req.params.id);

        res.status(200).json({
            success: true,
            message: "Area deleted successfully",
        });
    } catch (error) {
        handleAreaError(error, res, "Failed to delete area");
    }
}
