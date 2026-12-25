import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    createArea,
    deleteArea,
    getActiveAreas,
    getAllAreas,
    getAreaById,
    updateArea,
    updateAreaStatus,
} from "./areas.controller.js";

const areasRouter = Router();

areasRouter.get("/active", getActiveAreas);
areasRouter.get("/", authenticate, authorize("admin"), getAllAreas);
areasRouter.post("/", authenticate, authorize("admin"), createArea);
areasRouter.get("/:id", authenticate, authorize("admin"), getAreaById);
areasRouter.patch(
    "/:id/status",
    authenticate,
    authorize("admin"),
    updateAreaStatus
);
areasRouter.patch("/:id", authenticate, authorize("admin"), updateArea);
areasRouter.delete("/:id", authenticate, authorize("admin"), deleteArea);

export default areasRouter;
