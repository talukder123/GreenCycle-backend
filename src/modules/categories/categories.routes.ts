import { Router } from "express";
import {
    authorize,
    authenticate,
} from "../../middleware/auth.middleware.js";
import {
    createCategory,
    deleteCategory,
    getActiveCategories,
    getAllCategories,
    getCategoryById,
    updateCategory,
} from "./categories.controller.js";

const categoriesRouter = Router();

categoriesRouter.get("/active", getActiveCategories);
categoriesRouter.get("/", authenticate, authorize("admin"), getAllCategories);
categoriesRouter.get(
    "/:id",
    authenticate,
    authorize("admin"),
    getCategoryById
);
categoriesRouter.post("/", authenticate, authorize("admin"), createCategory);
categoriesRouter.patch(
    "/:id",
    authenticate,
    authorize("admin"),
    updateCategory
);
categoriesRouter.delete(
    "/:id",
    authenticate,
    authorize("admin"),
    deleteCategory
);

export default categoriesRouter;
