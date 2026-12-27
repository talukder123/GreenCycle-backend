import type { Request, Response } from "express";
import * as operatorService from "./operators.service.js";
import type {
    CreateOperatorInput,
    UpdateOperatorInput,
    UpdateOperatorStatusInput,
} from "./operators.model.js";

type OperatorIdParams = {
    id: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid operator details.",
    "Invalid operator ID",
    "Full name is required.",
    "Full name must be between 2 and 100 characters.",
    "Email address is required.",
    "Enter a valid email address.",
    "Email address is too long.",
    "Enter a valid phone number (10-15 digits).",
    "Password is required.",
    "Use at least 8 characters.",
    "Password must be 128 characters or fewer.",
    "Include at least one letter and a number.",
    "Profile image must be a valid uploaded image URL.",
    "Profile image URL is too long.",
    "Role cannot be supplied by the client.",
    "Protected account fields cannot be updated",
    "No valid fields provided for update",
    "isBlocked must be a boolean",
    "Invalid page number",
    "Limit must be between 1 and 50",
    "Invalid operator status filter",
    "Invalid search filter",
    "Search term is too long",
    "Invalid sort field",
    "Invalid sort order",
]);

function handleOperatorError(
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

        if (error.message === "Operator not found") {
            res.status(404).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (error.message === "An account with this email already exists") {
            res.status(409).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (
            error.message ===
            "Operator has existing collection records and cannot be deleted. Deactivate the operator instead."
        ) {
            res.status(409).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (
            error.message ===
            "Authentication service is temporarily unavailable."
        ) {
            res.status(503).json({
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

export async function createOperator(
    req: Request<Record<string, never>, unknown, CreateOperatorInput>,
    res: Response
): Promise<void> {
    try {
        const operator = await operatorService.createOperator(req.body);

        res.status(201).json({
            success: true,
            message: "Operator created successfully",
            data: operator,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to create operator");
    }
}

export async function getAllOperators(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const operators = await operatorService.getAllOperators(req.query);

        res.status(200).json({
            success: true,
            message: "Operators retrieved successfully",
            data: operators,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to retrieve operators");
    }
}

export async function getOperatorById(
    req: Request<OperatorIdParams>,
    res: Response
): Promise<void> {
    try {
        const operator = await operatorService.getOperatorById(req.params.id);

        res.status(200).json({
            success: true,
            message: "Operator retrieved successfully",
            data: operator,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to retrieve operator");
    }
}

export async function updateOperator(
    req: Request<OperatorIdParams, unknown, UpdateOperatorInput>,
    res: Response
): Promise<void> {
    try {
        const operator = await operatorService.updateOperator(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Operator updated successfully",
            data: operator,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to update operator");
    }
}

export async function updateOperatorStatus(
    req: Request<OperatorIdParams, unknown, UpdateOperatorStatusInput>,
    res: Response
): Promise<void> {
    try {
        const operator = await operatorService.updateOperatorStatus(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Operator status updated successfully",
            data: operator,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to update operator status");
    }
}

export async function getOperatorStats(
    req: Request<OperatorIdParams>,
    res: Response
): Promise<void> {
    try {
        const stats = await operatorService.getOperatorStats(
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: "Operator statistics retrieved successfully",
            data: stats,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to retrieve operator statistics");
    }
}

export async function getOperatorAssignedRequests(
    req: Request<OperatorIdParams>,
    res: Response
): Promise<void> {
    try {
        const requests =
            await operatorService.getOperatorAssignedRequests(
                req.params.id
            );

        res.status(200).json({
            success: true,
            message: "Operator requests retrieved successfully",
            data: requests,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to retrieve operator requests");
    }
}

export async function deleteOperator(
    req: Request<OperatorIdParams>,
    res: Response
): Promise<void> {
    try {
        const result = await operatorService.deleteOperator(
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: "Operator deleted successfully",
            data: result,
        });
    } catch (error) {
        handleOperatorError(error, res, "Failed to delete operator");
    }
}
