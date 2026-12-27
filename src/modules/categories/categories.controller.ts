import type { Request, Response } from "express";
import * as categoryService from "./categories.service.js";
import type {
    Category,
    CreateCategoryInput,
    UpdateCategoryInput,
} from "./categories.model.js";

type CategoryIdParams = {
    id: string;
};

const BAD_REQUEST_MESSAGES = new Set([
    "Invalid category ID",
    "Category image is required",
    "Category image must be an uploaded image URL or local image path",
    "Category image URL is too long",
    "Invalid page number",
    "Limit must be between 1 and 50",
    "Invalid category status filter",
    "Invalid search filter",
    "Search term is too long",
    "Invalid sort field",
    "Invalid sort order",
]);

function handleCategoryError(
    error: unknown,
    res: Response,
    fallbackMessage: string
): void {
    if (error instanceof Error) {
        if (BAD_REQUEST_MESSAGES.has(error.message)) {
            res.status(400).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (error.message === "Category not found") {
            res.status(404).json({
                success: false,
                message: error.message,
            });
            return;
        }

        if (
            error.message === "A category with this name already exists" ||
            error.message ===
                "Category has existing collection records and cannot be deleted. Deactivate the category instead."
        ) {
            res.status(409).json({
                success: false,
                message: error.message,
            });
            return;
        }
    }

    console.error(error);
    res.status(500).json({
        success: false,
        message: fallbackMessage,
    });
}

export async function getAllCategories(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const categories = await categoryService.getAllCategories(req.query);

        res.status(200).json({
            success: true,
            message: "Categories retrieved successfully",
            data: categories,
        });
    } catch (error) {
        handleCategoryError(error, res, "Failed to retrieve categories");
    }
}

export async function getActiveCategories(
    _req: Request,
    res: Response
): Promise<void> {
    try {
        const categories = await categoryService.getActiveCategories();

        res.status(200).json({
            success: true,
            message: "Active categories retrieved successfully",
            data: categories,
        });
    } catch (error) {
        handleCategoryError(error, res, "Failed to retrieve active categories");
    }
}

export async function getCategoryById(
    req: Request<CategoryIdParams>,
    res: Response
): Promise<void> {
    try {
        const category = await categoryService.getCategoryById(req.params.id);

        res.status(200).json({
            success: true,
            message: "Category retrieved successfully",
            data: category,
        });
    } catch (error) {
        handleCategoryError(error, res, "Failed to retrieve category");
    }
}

export async function createCategory(
    req: Request<Record<string, never>, unknown, CreateCategoryInput>,
    res: Response
): Promise<void> {
    try {
        const category = await categoryService.createCategory(req.body);

        res.status(201).json({
            success: true,
            message: "Category created successfully",
            data: category,
        });
    } catch (error) {
        handleCategoryError(error, res, "Failed to create category");
    }
}

export async function updateCategory(
    req: Request<CategoryIdParams, unknown, UpdateCategoryInput>,
    res: Response
): Promise<void> {
    try {
        const category = await categoryService.updateCategory(
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: "Category updated successfully",
            data: category,
        });
    } catch (error) {
        handleCategoryError(error, res, "Failed to update category");
    }
}

export async function deleteCategory(
    req: Request<CategoryIdParams>,
    res: Response
): Promise<void> {
    try {
        await categoryService.deleteCategory(req.params.id);

        res.status(200).json({
            success: true,
            message: "Category deleted successfully",
        });
    } catch (error) {
        handleCategoryError(error, res, "Failed to delete category");
    }
}
