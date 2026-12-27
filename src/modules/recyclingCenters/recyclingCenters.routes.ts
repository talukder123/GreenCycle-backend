import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    createRecyclingCenter,
    getActiveRecyclingCenters,
    getAllRecyclingCenters,
    getRecyclingCenterById,
    updateRecyclingCenter,
    updateRecyclingCenterStatus,
} from "./recyclingCenters.controller.js";

const recyclingCentersRouter = Router();

recyclingCentersRouter.get(
    "/active",
    authenticate,
    authorize("operator"),
    getActiveRecyclingCenters
);
recyclingCentersRouter.get(
    "/",
    authenticate,
    authorize("admin"),
    getAllRecyclingCenters
);
recyclingCentersRouter.post(
    "/",
    authenticate,
    authorize("admin"),
    createRecyclingCenter
);
recyclingCentersRouter.get(
    "/:id",
    authenticate,
    authorize("admin"),
    getRecyclingCenterById
);
recyclingCentersRouter.patch(
    "/:id/status",
    authenticate,
    authorize("admin"),
    updateRecyclingCenterStatus
);
recyclingCentersRouter.patch(
    "/:id",
    authenticate,
    authorize("admin"),
    updateRecyclingCenter
);

export default recyclingCentersRouter;
