import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    assignOperator,
    cancelRequest,
    createRequest,
    getAllRequests,
    getAssignedRequestById,
    getAssignedRequests,
    getMyRequests,
    getRequestById,
    recordCollection,
    schedulePickup,
    updateRequest,
    updateRequestStatus,
} from "./requests.controller.js";

const requestsRouter = Router();

requestsRouter.get("/my", authenticate, authorize("customer"), getMyRequests);
requestsRouter.get(
    "/assigned",
    authenticate,
    authorize("operator"),
    getAssignedRequests
);
requestsRouter.get(
    "/assigned/:id",
    authenticate,
    authorize("operator"),
    getAssignedRequestById
);

requestsRouter.post("/", authenticate, authorize("customer"), createRequest);
requestsRouter.get("/", authenticate, authorize("admin"), getAllRequests);

requestsRouter.patch(
    "/:id/status",
    authenticate,
    authorize("admin"),
    updateRequestStatus
);
requestsRouter.patch(
    "/:id/assign",
    authenticate,
    authorize("admin"),
    assignOperator
);
requestsRouter.patch(
    "/:id/schedule",
    authenticate,
    authorize("operator"),
    schedulePickup
);
requestsRouter.patch(
    "/:id/collection",
    authenticate,
    authorize("operator"),
    recordCollection
);
requestsRouter.patch(
    "/:id/cancel",
    authenticate,
    authorize("customer"),
    cancelRequest
);
requestsRouter.patch(
    "/:id",
    authenticate,
    authorize("customer"),
    updateRequest
);

requestsRouter.get("/:id", authenticate, getRequestById);

export default requestsRouter;
