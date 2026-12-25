import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    createOperator,
    getAllOperators,
    getOperatorById,
    updateOperator,
    updateOperatorStatus,
} from "./operators.controller.js";

const operatorsRouter = Router();

operatorsRouter.post("/", authenticate, authorize("admin"), createOperator);
operatorsRouter.get("/", authenticate, authorize("admin"), getAllOperators);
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

export default operatorsRouter;
