import type { Request, Response } from "express";
import * as requestService from "./requests.service.js";
import type {
    AssignOperatorInput,
    CreateRequestInput,
    RecordCollectionInput,
    SchedulePickupInput,
    UpdateRequestInput,
    UpdateRequestStatusInput,
} from "./requests.model.js";

type RequestIdParams = {
    id: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "At least one waste category is required",
    "Too many waste categories selected",
    "Duplicate categories are not allowed",
    "Invalid request item",
    "Invalid category ID",
    "Estimated weight must be a positive number",
    "Weight must not exceed 10000 kg",
    "One or more selected categories are invalid or inactive",
    "Selected category pricing is invalid",
    "Pickup details are required",
    "Pickup address is required",
    "Pickup address is too long",
    "Invalid area ID",
    "Selected service area is invalid or inactive",
    "Preferred pickup date is invalid",
    "Preferred pickup date cannot be in the past",
    "Preferred pickup time slot is required",
    "Preferred pickup time slot is too long",
    "Pickup instructions must be a string",
    "Pickup instructions are too long",
    "Description must be a string",
    "Description is too long",
    "Image URL must be a valid uploaded image URL",
    "Image URL is too long",
    "Invalid pickup details",
    "Protected pickup fields cannot be updated",
    "Protected request fields cannot be updated",
    "No valid fields provided for update",
    "Invalid request ID",
    "Invalid page number",
    "Limit must be between 1 and 100",
    "Invalid request status filter",
    "Invalid payment status filter",
    "Invalid search filter",
    "Search term is too long",
    "Invalid date filter",
    "Invalid date range",
    "Invalid sort field",
    "Invalid sort order",
    "Status must be APPROVED or REJECTED",
    "Rejection reason is required",
    "Rejection reason is too long",
    "Conflicting operator IDs were provided",
    "Invalid operator ID",
    "Operator ID is required",
    "Selected operator is invalid or unavailable",
    "Scheduled pickup date is invalid",
    "Scheduled pickup date cannot be in the past",
    "Scheduled pickup time slot is required",
    "Scheduled pickup time slot is too long",
    "Actual weights for all request categories are required",
    "Actual weights must be provided for every request category",
    "Invalid collection item",
    "Actual weight must be a positive number",
    "Collected date is invalid",
    "Collection notes must be a string",
    "Collection notes are too long",
]);

const CONFLICT_MESSAGES = new Set([
    "Request is no longer editable",
    "Only pending requests can be updated",
    "Request cannot be cancelled at this stage",
    "Request status changed. Please try again.",
    "Request status transition is not allowed",
    "Operator can only be assigned before collection begins",
    "Operator is already assigned to this request",
    "Request assignment changed. Please try again.",
    "Request is not eligible for scheduling",
    "Request is not eligible for collection",
]);

function handleRequestError(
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

export async function createRequest(
    req: Request<Record<string, never>, unknown, CreateRequestInput>,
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

        const request = await requestService.createRequest(
            req.user.id,
            req.body
        );

        res.status(201).json({
            success: true,
            message: "Collection request created successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to create collection request");
    }
}

export async function getMyRequests(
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

        const result = await requestService.getMyRequests(
            req.user.id,
            req.query
        );

        res.status(200).json({
            success: true,
            message: "Requests retrieved successfully",
            data: result,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to retrieve requests");
    }
}

export async function getRequestById(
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

        const request = await requestService.getRequestById(
            req.params.id,
            req.user
        );

        res.status(200).json({
            success: true,
            message: "Request retrieved successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to retrieve request");
    }
}

export async function updateRequest(
    req: Request<RequestIdParams, unknown, UpdateRequestInput>,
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

        const request = await requestService.updateRequest(
            req.params.id,
            req.user.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Request updated successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to update request");
    }
}

export async function cancelRequest(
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

        const request = await requestService.cancelRequest(
            req.params.id,
            req.user.id
        );

        res.status(200).json({
            success: true,
            message: "Request cancelled successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to cancel request");
    }
}

export async function getAllRequests(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const result = await requestService.getAllRequests(req.query);

        res.status(200).json({
            success: true,
            message: "Requests retrieved successfully",
            data: result,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to retrieve requests");
    }
}

export async function updateRequestStatus(
    req: Request<RequestIdParams, unknown, UpdateRequestStatusInput>,
    res: Response
): Promise<void> {
    try {
        const request = await requestService.updateRequestStatus(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Request status updated successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to update request status");
    }
}

export async function assignOperator(
    req: Request<RequestIdParams, unknown, AssignOperatorInput>,
    res: Response
): Promise<void> {
    try {
        const request = await requestService.assignOperator(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Operator assigned successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to assign operator");
    }
}

export async function getAssignedRequests(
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

        const result = await requestService.getAssignedRequests(
            req.user.id,
            req.query
        );

        res.status(200).json({
            success: true,
            message: "Assigned requests retrieved successfully",
            data: result,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to retrieve assigned requests");
    }
}

export async function getAssignedRequestById(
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

        const request = await requestService.getAssignedRequestById(
            req.params.id,
            req.user.id
        );

        res.status(200).json({
            success: true,
            message: "Assigned request retrieved successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to retrieve assigned request");
    }
}

export async function schedulePickup(
    req: Request<RequestIdParams, unknown, SchedulePickupInput>,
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

        const request = await requestService.schedulePickup(
            req.params.id,
            req.user.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Pickup scheduled successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to schedule pickup");
    }
}

export async function recordCollection(
    req: Request<RequestIdParams, unknown, RecordCollectionInput>,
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

        const request = await requestService.recordCollection(
            req.params.id,
            req.user.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Collection recorded successfully",
            data: request,
        });
    } catch (error) {
        handleRequestError(error, res, "Failed to record collection");
    }
}
