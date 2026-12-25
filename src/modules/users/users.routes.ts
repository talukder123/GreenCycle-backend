import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    getOwnProfile,
    getUserById,
    updateOwnProfile,
} from "./users.controller.js";

const usersRouter = Router();

usersRouter.get("/me", authenticate, getOwnProfile);
usersRouter.patch("/me", authenticate, updateOwnProfile);
usersRouter.get("/:userId", authenticate, authorize("admin"), getUserById);

export default usersRouter;
