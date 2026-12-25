import type { Request, Response } from "express";
import * as paymentService from "./payments.service.js";
import type { InitiatePaymentInput } from "./payments.model.js";

type PaymentIdParams = {
    paymentId: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid request ID",
    "Invalid payment ID",
    "Request has no valid payable amount",
    "Request currency is not supported for payment",
    "Invalid payment status filter",
    "Invalid page number",
    "Limit must be between 1 and 100",
    "Payment session could not be created for this request",
]);

const NOT_FOUND_MESSAGES = new Set([
    "Request not found",
    "Payment not found",
]);

const CONFLICT_MESSAGES = new Set([
    "Request is not eligible for payment",
    "Request has already been paid",
    "A payment is already in progress for this request",
]);

function handlePaymentError(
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

        if (NOT_FOUND_MESSAGES.has(error.message)) {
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

        if (error.message === "Failed to create payment session") {
            res.status(502).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (
            error.message === "Payment service is not configured." ||
            error.message === "Payment service is temporarily unavailable." ||
            error.message === "Payment client URL is not configured."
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

export async function initiatePayment(
    req: Request<Record<string, never>, unknown, InitiatePaymentInput>,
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

        const payment = await paymentService.initiatePayment(
            req.user.id,
            req.body
        );

        res.status(201).json({
            success: true,
            message: "Payment session created successfully",
            data: payment,
        });
    } catch (error) {
        handlePaymentError(error, res, "Failed to initiate payment");
    }
}

export async function getMyPayments(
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

        const payments = await paymentService.getMyPayments(
            req.user.id,
            req.query
        );

        res.status(200).json({
            success: true,
            message: "Payments retrieved successfully",
            data: payments,
        });
    } catch (error) {
        handlePaymentError(error, res, "Failed to retrieve payments");
    }
}

export async function getPaymentById(
    req: Request<PaymentIdParams>,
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

        const payment = await paymentService.getPaymentById(
            req.params.paymentId,
            req.user
        );

        res.status(200).json({
            success: true,
            message: "Payment retrieved successfully",
            data: payment,
        });
    } catch (error) {
        handlePaymentError(error, res, "Failed to retrieve payment");
    }
}

export async function getPaymentStatus(
    req: Request<PaymentIdParams>,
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

        const status = await paymentService.getPaymentStatus(
            req.params.paymentId,
            req.user
        );

        res.status(200).json({
            success: true,
            message: "Payment status retrieved successfully",
            data: status,
        });
    } catch (error) {
        handlePaymentError(error, res, "Failed to retrieve payment status");
    }
}

export async function handleStripeWebhook(
    req: Request,
    res: Response
): Promise<void> {
    const signatureHeader = req.headers["stripe-signature"];
    const signature = Array.isArray(signatureHeader)
        ? signatureHeader[0]
        : signatureHeader;

    if (typeof signature !== "string" || !Buffer.isBuffer(req.body)) {
        res.status(400).json({
            success: false,
            message: "Invalid Stripe webhook request.",
        });
        return;
    }

    let event;

    try {
        event = paymentService.verifyStripeWebhookEvent(req.body, signature);
    } catch (error) {
        const message = error instanceof Error ? error.message : "";

        if (
            message === "Stripe webhook secret is not configured on the server." ||
            message === "Stripe is not configured on the server."
        ) {
            console.error("Stripe webhook is not configured.");
            res.status(500).json({
                success: false,
                message: "Payment webhook is not configured.",
            });
            return;
        }

        console.error(
            "Stripe webhook signature verification failed:",
            message || "unknown error"
        );
        res.status(400).json({
            success: false,
            message: "Invalid Stripe webhook signature.",
        });
        return;
    }

    try {
        const result = await paymentService.processStripeWebhookEvent(event);

        res.status(200).json({
            received: true,
            processed: result.processed,
        });
    } catch (error) {
        console.error(
            "Stripe webhook processing failed:",
            error instanceof Error ? error.message : "unknown error"
        );
        res.status(500).json({
            success: false,
            message: "Stripe webhook processing failed.",
        });
    }
}
