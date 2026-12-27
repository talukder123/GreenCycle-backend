import { MongoServerError, type Collection, type ObjectId } from "mongodb";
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

const RECYCLING_CENTER_NAME_INDEX = "unique_recycling_center_name_ci";

export async function ensureRecyclingCenterIndexes(): Promise<void> {
    try {
        await recyclingCenters.createIndex(
            { name: 1 },
            {
                name: RECYCLING_CENTER_NAME_INDEX,
                unique: true,
                collation: { locale: "en", strength: 2 },
            }
        );
    } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) {
            console.warn(
                "Skipping unique recycling center name index because existing duplicate names were found."
            );
            return;
        }

        throw error;
    }
}
