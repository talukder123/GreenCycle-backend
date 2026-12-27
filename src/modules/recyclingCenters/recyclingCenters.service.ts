import { ObjectId } from "mongodb";
import {
    recyclingCenters,
    type CreateRecyclingCenterInput,
    type RecyclingCenter,
    type UpdateRecyclingCenterInput,
    type UpdateRecyclingCenterStatusInput,
} from "./recyclingCenters.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

function parseRecyclingCenterId(id: string): ObjectId {
    if (typeof id !== "string" || !OBJECT_ID_PATTERN.test(id.trim())) {
        throw new Error("Invalid recycling center ID");
    }

    return new ObjectId(id.trim());
}

function requireNonEmptyString(value: unknown, message: string): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(message);
    }

    return value.trim();
}

export async function createRecyclingCenter(
    centerData: CreateRecyclingCenterInput
): Promise<RecyclingCenter> {
    if (!centerData) {
        throw new Error("Recycling center name is required");
    }

    const name = requireNonEmptyString(
        centerData.name,
        "Recycling center name is required"
    );
    const location = requireNonEmptyString(
        centerData.location,
        "Location is required"
    );
    const description = requireNonEmptyString(
        centerData.description,
        "Description is required"
    );

    const now = new Date();

    const newCenter: RecyclingCenter = {
        _id: new ObjectId(),
        name,
        location,
        description,
        isActive: true,
        createdAt: now,
        updatedAt: now,
    };

    await recyclingCenters.insertOne(newCenter);

    return newCenter;
}

export async function getAllRecyclingCenters(): Promise<RecyclingCenter[]> {
    return recyclingCenters.find().sort({ name: 1 }).toArray();
}

export async function getActiveRecyclingCenters(): Promise<RecyclingCenter[]> {
    return recyclingCenters.find({ isActive: true }).sort({ name: 1 }).toArray();
}

export async function getRecyclingCenterById(
    id: string
): Promise<RecyclingCenter> {
    const objectId = parseRecyclingCenterId(id);

    const center = await recyclingCenters.findOne({ _id: objectId });
    if (!center) {
        throw new Error("Recycling center not found");
    }

    return center;
}

export async function updateRecyclingCenter(
    id: string,
    updateData: UpdateRecyclingCenterInput
): Promise<RecyclingCenter> {
    const objectId = parseRecyclingCenterId(id);

    if (!updateData) {
        throw new Error("No fields provided for update");
    }

    const normalizedUpdates: UpdateRecyclingCenterInput = {};

    if (updateData.name !== undefined) {
        normalizedUpdates.name = requireNonEmptyString(
            updateData.name,
            "Recycling center name is required"
        );
    }

    if (updateData.location !== undefined) {
        normalizedUpdates.location = requireNonEmptyString(
            updateData.location,
            "Location is required"
        );
    }

    if (updateData.description !== undefined) {
        normalizedUpdates.description = requireNonEmptyString(
            updateData.description,
            "Description is required"
        );
    }

    if (updateData.isActive !== undefined) {
        if (typeof updateData.isActive !== "boolean") {
            throw new Error("isActive must be a boolean");
        }

        normalizedUpdates.isActive = updateData.isActive;
    }

    if (Object.keys(normalizedUpdates).length === 0) {
        throw new Error("No fields provided for update");
    }

    const updatedCenter = await recyclingCenters.findOneAndUpdate(
        { _id: objectId },
        { $set: { ...normalizedUpdates, updatedAt: new Date() } },
        { returnDocument: "after" }
    );

    if (!updatedCenter) {
        throw new Error("Recycling center not found");
    }

    return updatedCenter;
}

export async function updateRecyclingCenterStatus(
    id: string,
    statusData: UpdateRecyclingCenterStatusInput
): Promise<RecyclingCenter> {
    const objectId = parseRecyclingCenterId(id);

    if (!statusData || typeof statusData.isActive !== "boolean") {
        throw new Error("isActive must be a boolean");
    }

    const updatedCenter = await recyclingCenters.findOneAndUpdate(
        { _id: objectId },
        {
            $set: {
                isActive: statusData.isActive,
                updatedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedCenter) {
        throw new Error("Recycling center not found");
    }

    return updatedCenter;
}
