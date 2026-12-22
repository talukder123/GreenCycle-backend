import { Router } from "express";
import {
    createCategory,
    deleteCategory,
    getActiveCategories,
    getAllCategories,
    getCategoryById,
    updateCategory,
} from "./categories.controller.js";

const categoriesRouter = Router();

categoriesRouter.get("/", getAllCategories);
categoriesRouter.get("/active", getActiveCategories);
categoriesRouter.get("/:id", getCategoryById);
categoriesRouter.post("/", createCategory);
categoriesRouter.patch("/:id", updateCategory);
categoriesRouter.delete("/:id", deleteCategory);

export default categoriesRouter;
