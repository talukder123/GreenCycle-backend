import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export interface Category {
    _id: ObjectId;
    name: string;
    description: string;
    image: string;
    pricePerKg: number;
    acceptedWaste: string[];
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export type CreateCategoryInput = Pick<
    Category,
    "name" | "description" | "image" | "pricePerKg"
> & {
    acceptedWaste?: string[];
};

export type UpdateCategoryInput = Partial<
    Pick<
        Category,
        "name" | "description" | "image" | "pricePerKg" | "acceptedWaste" | "isActive"
    >
>;

export const categories: Collection<Category> = db.collection<Category>("categories");
