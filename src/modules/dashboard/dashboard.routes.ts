import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import { getAdminDashboard } from "./dashboard.controller.js";

const dashboardRouter = Router();

dashboardRouter.get(
    "/admin",
    authenticate,
    authorize("admin"),
    getAdminDashboard
);

export default dashboardRouter;
