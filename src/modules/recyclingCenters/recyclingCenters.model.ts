import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export interface RecyclingCenter {
    _id: ObjectId;
    name: string;
    location: string;
    description: string;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export type CreateRecyclingCenterInput = Pick<
    RecyclingCenter,
    "name" | "location" | "description"
>;

export type UpdateRecyclingCenterInput = Partial<
    Pick<RecyclingCenter, "name" | "location" | "description" | "isActive">
>;

export type UpdateRecyclingCenterStatusInput = Pick<
    RecyclingCenter,
    "isActive"
>;

export const recyclingCenters: Collection<RecyclingCenter> =
    db.collection<RecyclingCenter>("recyclingCenters");
