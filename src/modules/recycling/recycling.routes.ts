import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    completeRecyclingRequest,
    getEligibleRecyclingRequests,
    getRecyclingRequestById,
    saveRecyclingRecords,
} from "./recycling.controller.js";

const recyclingRouter = Router();

recyclingRouter.get(
    "/",
    authenticate,
    authorize("operator"),
    getEligibleRecyclingRequests
);
recyclingRouter.get(
    "/:requestId",
    authenticate,
    authorize("operator"),
    getRecyclingRequestById
);
recyclingRouter.put(
    "/:requestId",
    authenticate,
    authorize("operator"),
    saveRecyclingRecords
);
recyclingRouter.patch(
    "/:requestId/complete",
    authenticate,
    authorize("operator"),
    completeRecyclingRequest
);

export default recyclingRouter;
