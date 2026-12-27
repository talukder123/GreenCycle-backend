import { ObjectId, type Filter } from "mongodb";
import { isTrustedUploadedImageUrl } from "../../utils/image-url.js";
import {
    buildSearchOrFilter,
    combineFilters,
    getSearchTerm,
    normalizeListQuery,
    parseActiveStatusFilter,
    parseSort,
} from "../../utils/list-query.js";
import {
    buildPaginationResult,
    parsePagination,
    type PaginatedResult,
} from "../../utils/pagination.js";
import {
    requests,
    type RequestDocument,
} from "../requests/requests.model.js";
import {
    categories,
    type Category,
    type CreateCategoryInput,
    type UpdateCategoryInput,
} from "./categories.model.js";

const MAX_CATEGORY_IMAGE_LENGTH = 2048;
const CATEGORY_IMAGE_REQUIRED_MESSAGE = "Category image is required";
const CATEGORY_IMAGE_INVALID_MESSAGE =
    "Category image must be an uploaded image URL or local image path";
const CATEGORY_IMAGE_TOO_LONG_MESSAGE = "Category image URL is too long";
const CATEGORY_IN_USE_MESSAGE =
    "Category has existing collection records and cannot be deleted. Deactivate the category instead.";

const CATEGORY_SORT_FIELD_MAP: Record<string, string> = {
    name: "name",
    description: "description",
    pricePerKg: "pricePerKg",
    isActive: "isActive",
    status: "isActive",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
};

function parseCategoryId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
        throw new Error("Invalid category ID");
    }

    return new ObjectId(id);
}

export function validateCategoryImage(
    value: unknown,
    existingImage?: string
): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(CATEGORY_IMAGE_REQUIRED_MESSAGE);
    }

    const image = value.trim();

    if (
        typeof existingImage === "string" &&
        image === existingImage.trim()
    ) {
        return image;
    }

    if (image.length > MAX_CATEGORY_IMAGE_LENGTH) {
        throw new Error(CATEGORY_IMAGE_TOO_LONG_MESSAGE);
    }

    if (image.startsWith("/")) {
        return image;
    }

    if (isTrustedUploadedImageUrl(image)) {
        return image;
    }

    throw new Error(CATEGORY_IMAGE_INVALID_MESSAGE);
}

export async function createCategory(categoryData: CreateCategoryInput): Promise<Category> {
    const name = categoryData.name.trim();
    const image = validateCategoryImage(categoryData.image);

    const existingCategory = await categories.findOne({ name });
    if (existingCategory) {
        throw new Error("A category with this name already exists");
    }

    const now = new Date();

    const newCategory: Category = {
        _id: new ObjectId(),
        name,
        description: categoryData.description,
        image,
        pricePerKg: categoryData.pricePerKg,
        acceptedWaste: categoryData.acceptedWaste ?? [],
        isActive: true,
        createdAt: now,
        updatedAt: now,
    };

    await categories.insertOne(newCategory);

    return newCategory;
}

export async function getAllCategories(
    rawQuery: unknown = {}
): Promise<PaginatedResult<Category>> {
    const query = normalizeListQuery(rawQuery);
    const { page, limit } = parsePagination(query);
    const search = getSearchTerm(query);
    const status = parseActiveStatusFilter(
        query,
        "Invalid category status filter"
    );
    const { sortField, sortOrder } = parseSort(
        query,
        CATEGORY_SORT_FIELD_MAP,
        "name",
        1
    );
    const conditions: Filter<Category>[] = [];

    if (status === "active") {
        conditions.push({ isActive: true });
    } else if (status === "inactive") {
        conditions.push({ isActive: { $ne: true } });
    }

    if (search) {
        conditions.push(
            buildSearchOrFilter<Category>(search, ["name"])
        );
    }

    const filter = combineFilters(conditions);
    const [items, totalItems] = await Promise.all([
        categories
            .find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        categories.countDocuments(filter),
    ]);

    return buildPaginationResult(items, page, limit, totalItems);
}

export async function getActiveCategories(): Promise<Category[]> {
    return categories.find({ isActive: true }).sort({ name: 1 }).toArray();
}

export async function getCategoryById(id: string): Promise<Category> {
    const objectId = parseCategoryId(id);

    const category = await categories.findOne({ _id: objectId });
    if (!category) {
        throw new Error("Category not found");
    }

    return category;
}

export async function updateCategory(
    id: string,
    updateData: UpdateCategoryInput
): Promise<Category> {
    const objectId = parseCategoryId(id);
    const providedFields = Object.keys(updateData ?? {}).filter(
        (field) => updateData[field as keyof UpdateCategoryInput] !== undefined
    );
    const isStatusOnlyUpdate =
        providedFields.length === 1 && providedFields[0] === "isActive";

    let normalizedUpdates: UpdateCategoryInput = updateData;

    if (updateData.image !== undefined) {
        const existingCategory = await categories.findOne(
            { _id: objectId },
            { projection: { image: 1 } }
        );

        if (!existingCategory) {
            throw new Error("Category not found");
        }

        normalizedUpdates = {
            ...updateData,
            image: validateCategoryImage(updateData.image, existingCategory.image),
        };
    } else if (!isStatusOnlyUpdate) {
        throw new Error(CATEGORY_IMAGE_REQUIRED_MESSAGE);
    }

    if (updateData.name !== undefined) {
        const name = updateData.name.trim();

        const duplicateCategory = await categories.findOne({
            _id: { $ne: objectId },
            name,
        });

        if (duplicateCategory) {
            throw new Error("A category with this name already exists");
        }

        normalizedUpdates = { ...normalizedUpdates, name };
    }

    const updatedCategory = await categories.findOneAndUpdate(
        { _id: objectId },
        { $set: { ...normalizedUpdates, updatedAt: new Date() } },
        { returnDocument: "after" }
    );

    if (!updatedCategory) {
        throw new Error("Category not found");
    }

    return updatedCategory;
}

export async function deleteCategory(id: string): Promise<void> {
    const objectId = parseCategoryId(id);
    const [existingCategory, referenceCount] = await Promise.all([
        categories.findOne(
            { _id: objectId },
            { projection: { _id: 1 } }
        ),
        requests.countDocuments({
            "items.categoryId": {
                $in: [objectId, objectId.toHexString()],
            },
        } as Filter<RequestDocument>),
    ]);

    if (!existingCategory) {
        throw new Error("Category not found");
    }

    if (referenceCount > 0) {
        throw new Error(CATEGORY_IN_USE_MESSAGE);
    }

    const result = await categories.deleteOne({ _id: objectId });
    if (result.deletedCount === 0) {
        throw new Error("Category not found");
    }
}
