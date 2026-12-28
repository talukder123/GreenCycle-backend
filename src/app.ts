
/// <reference path="./types/express.d.ts" />

import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import categoriesRouter from "./modules/categories/categories.routes.js";
import uploadsRouter from "./modules/uploads/uploads.routes.js";
import areasRouter from "./modules/areas/areas.routes.js";
import usersRouter from "./modules/users/users.routes.js";
import operatorsRouter from "./modules/operators/operators.routes.js";
import requestsRouter from "./modules/requests/requests.routes.js";
import recyclingRouter from "./modules/recycling/recycling.routes.js";
import recyclingCentersRouter from "./modules/recyclingCenters/recyclingCenters.routes.js";
import paymentsRouter from "./modules/payments/payments.routes.js";
import dashboardRouter from "./modules/dashboard/dashboard.routes.js";
import notificationsRouter from "./modules/notifications/notifications.routes.js";
import aiRouter from "./modules/ai/ai.routes.js";
import { handleStripeWebhook } from "./modules/payments/payments.controller.js";

const app = express();

const allowedOrigins = [
    "http://localhost:3000",
    "https://green-cycle-frontend.vercel.app",
];

if (process.env.CLIENT_URL) {
    allowedOrigins.push(process.env.CLIENT_URL);
}

// Middlewares
app.use(cors({
    origin: allowedOrigins,
    credentials: true,
}));

app.post(
    "/api/payments/webhook",
    express.raw({ type: "application/json" }),
    handleStripeWebhook
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/categories", categoriesRouter);
app.use("/api/uploads", uploadsRouter);
app.use("/api/areas", areasRouter);
app.use("/api/users", usersRouter);
app.use("/api/operators", operatorsRouter);
app.use("/api/requests", requestsRouter);
app.use("/api/recycling", recyclingRouter);
app.use("/api/recycling-centers", recyclingCentersRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/ai", aiRouter);

app.get("/", (_req, res) => {
    res.status(200).json({
        success: true,
        message: "GreenCycle API is running!",
    });
});

const jsonErrorHandler: ErrorRequestHandler = (
    error,
    _req,
    res,
    next
) => {
    if (
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        (error as { type?: unknown }).type === "entity.too.large"
    ) {
        res.status(413).json({
            success: false,
            message: "Request payload is too large.",
        });
        return;
    }

    next(error);
};

app.use(jsonErrorHandler);

export default app;