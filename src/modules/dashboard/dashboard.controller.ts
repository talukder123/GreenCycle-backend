import type { Request, Response } from "express";
import * as dashboardService from "./dashboard.service.js";

export async function getAdminDashboard(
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

        const dashboard = await dashboardService.getAdminDashboard();

        res.status(200).json({
            success: true,
            message: "Admin dashboard retrieved successfully",
            data: dashboard,
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve admin dashboard",
        });
    }
}

export async function getOperatorDashboard(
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

        const dashboard = await dashboardService.getOperatorDashboard(
            req.user.id
        );

        res.status(200).json({
            success: true,
            message: "Operator dashboard retrieved successfully",
            data: dashboard,
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve operator dashboard",
        });
    }
}
