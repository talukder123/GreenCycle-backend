import { ObjectId } from "mongodb";
import {
    categories,
    type Category,
    type CreateCategoryInput,
    type UpdateCategoryInput,
} from "./categories.model.js";

function parseCategoryId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
        throw new Error("Invalid category ID");
    }

    return new ObjectId(id);
}

export async function createCategory(categoryData: CreateCategoryInput): Promise<Category> {
    const name = categoryData.name.trim();

    const existingCategory = await categories.findOne({ name });
    if (existingCategory) {
        throw new Error("A category with this name already exists");
    }

    const now = new Date();

    const newCategory: Category = {
        _id: new ObjectId(),
        name,
        description: categoryData.description,
        image: categoryData.image,
        pricePerKg: categoryData.pricePerKg,
        acceptedWaste: categoryData.acceptedWaste ?? [],
        isActive: true,
        createdAt: now,
        updatedAt: now,
    };

    await categories.insertOne(newCategory);

    return newCategory;
}

export async function getAllCategories(): Promise<Category[]> {
    return categories.find().sort({ name: 1 }).toArray();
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
    let normalizedUpdates: UpdateCategoryInput = updateData;

    if (updateData.name !== undefined) {
        const name = updateData.name.trim();

        const duplicateCategory = await categories.findOne({
            _id: { $ne: objectId },
            name,
        });

        if (duplicateCategory) {
            throw new Error("A category with this name already exists");
        }

        normalizedUpdates = { ...updateData, name };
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

    const result = await categories.deleteOne({ _id: objectId });
    if (result.deletedCount === 0) {
        throw new Error("Category not found");
    }
}
