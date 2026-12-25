import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    getMyPayments,
    getPaymentById,
    getPaymentStatus,
    initiatePayment,
} from "./payments.controller.js";

const paymentsRouter = Router();

paymentsRouter.post(
    "/initiate",
    authenticate,
    authorize("customer"),
    initiatePayment
);
paymentsRouter.get(
    "/my",
    authenticate,
    authorize("customer"),
    getMyPayments
);
paymentsRouter.get(
    "/:paymentId/status",
    authenticate,
    authorize("customer", "admin"),
    getPaymentStatus
);
paymentsRouter.get(
    "/:paymentId",
    authenticate,
    authorize("customer", "admin"),
    getPaymentById
);

export default paymentsRouter;
