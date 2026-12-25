import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export interface Area {
    _id: ObjectId;
    name: string;
    city: string;
    description: string;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export type CreateAreaInput = Pick<Area, "name" | "city" | "description">;

export type UpdateAreaInput = Partial<
    Pick<Area, "name" | "city" | "description" | "isActive">
>;

export type UpdateAreaStatusInput = Pick<Area, "isActive">;

export const areas: Collection<Area> = db.collection<Area>("areas");

const AREA_NAME_CITY_INDEX = "unique_area_name_city_ci";

export async function ensureAreaIndexes(): Promise<void> {
    await areas.createIndex(
        { name: 1, city: 1 },
        {
            name: AREA_NAME_CITY_INDEX,
            unique: true,
            collation: { locale: "en", strength: 2 },
        }
    );
}
