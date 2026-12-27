import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    getAdminDashboard,
    getOperatorDashboard,
} from "./dashboard.controller.js";

const dashboardRouter = Router();

dashboardRouter.get(
    "/admin",
    authenticate,
    authorize("admin"),
    getAdminDashboard
);

dashboardRouter.get(
    "/operator",
    authenticate,
    authorize("operator"),
    getOperatorDashboard
);

export default dashboardRouter;
