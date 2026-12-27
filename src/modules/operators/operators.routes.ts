import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    createOperator,
    deleteOperator,
    getAllOperators,
    getOperatorAssignedRequests,
    getOperatorById,
    getOperatorStats,
    updateOperator,
    updateOperatorStatus,
} from "./operators.controller.js";

const operatorsRouter = Router();

operatorsRouter.post("/", authenticate, authorize("admin"), createOperator);
operatorsRouter.get("/", authenticate, authorize("admin"), getAllOperators);
operatorsRouter.get(
    "/:id/stats",
    authenticate,
    authorize("admin"),
    getOperatorStats
);
operatorsRouter.get(
    "/:id/requests",
    authenticate,
    authorize("admin"),
    getOperatorAssignedRequests
);
operatorsRouter.patch(
    "/:id/status",
    authenticate,
    authorize("admin"),
    updateOperatorStatus
);
operatorsRouter.get(
    "/:id",
    authenticate,
    authorize("admin"),
    getOperatorById
);
operatorsRouter.patch(
    "/:id",
    authenticate,
    authorize("admin"),
    updateOperator
);
operatorsRouter.delete(
    "/:id",
    authenticate,
    authorize("admin"),
    deleteOperator
);

export default operatorsRouter;
