import { MongoServerError, ObjectId, type Filter } from "mongodb";
import { db } from "../../config/database.js";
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
    areas,
    type Area,
    type CreateAreaInput,
    type UpdateAreaInput,
    type UpdateAreaStatusInput,
} from "./areas.model.js";

const DUPLICATE_AREA_MESSAGE =
    "An area with this name and city already exists";

const AREA_SORT_FIELD_MAP: Record<string, string> = {
    name: "name",
    city: "city",
    description: "description",
    isActive: "isActive",
    status: "isActive",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
};

function isDuplicateKeyError(error: unknown): boolean {
    return error instanceof MongoServerError && error.code === 11000;
}

function parseAreaId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
        throw new Error("Invalid area ID");
    }

    return new ObjectId(id);
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function requireNonEmptyString(value: unknown, message: string): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(message);
    }

    return value.trim();
}

async function findDuplicateArea(
    name: string,
    city: string,
    excludeId?: ObjectId
): Promise<Area | null> {
    const filter: Record<string, unknown> = {
        name: { $regex: `^${escapeRegExp(name)}$`, $options: "i" },
        city: { $regex: `^${escapeRegExp(city)}$`, $options: "i" },
    };

    if (excludeId) {
        filter._id = { $ne: excludeId };
    }

    return areas.findOne(filter);
}

export async function createArea(areaData: CreateAreaInput): Promise<Area> {
    if (!areaData) {
        throw new Error("Area name is required");
    }

    const name = requireNonEmptyString(
        areaData.name,
        "Area name is required"
    );
    const city = requireNonEmptyString(areaData.city, "City is required");
    const description = requireNonEmptyString(
        areaData.description,
        "Description is required"
    );

    const existingArea = await findDuplicateArea(name, city);
    if (existingArea) {
        throw new Error(DUPLICATE_AREA_MESSAGE);
    }

    const now = new Date();

    const newArea: Area = {
        _id: new ObjectId(),
        name,
        city,
        description,
        isActive: true,
        createdAt: now,
        updatedAt: now,
    };

    try {
        await areas.insertOne(newArea);
    } catch (error) {
        if (isDuplicateKeyError(error)) {
            throw new Error(DUPLICATE_AREA_MESSAGE);
        }

        throw error;
    }

    return newArea;
}

export async function getAllAreas(
    rawQuery: unknown = {}
): Promise<PaginatedResult<Area>> {
    const query = normalizeListQuery(rawQuery);
    const { page, limit } = parsePagination(query);
    const search = getSearchTerm(query);
    const status = parseActiveStatusFilter(
        query,
        "Invalid area status filter"
    );
    const { sortField, sortOrder } = parseSort(
        query,
        AREA_SORT_FIELD_MAP,
        "name",
        1
    );
    const conditions: Filter<Area>[] = [];

    if (status === "active") {
        conditions.push({ isActive: true });
    } else if (status === "inactive") {
        conditions.push({ isActive: { $ne: true } });
    }

    if (search) {
        conditions.push(
            buildSearchOrFilter<Area>(search, ["name", "city"])
        );
    }

    const filter = combineFilters(conditions);
    const [items, totalItems] = await Promise.all([
        areas
            .find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        areas.countDocuments(filter),
    ]);

    return buildPaginationResult(items, page, limit, totalItems);
}

export async function getActiveAreas(): Promise<Area[]> {
    return areas.find({ isActive: true }).sort({ name: 1 }).toArray();
}

export async function getAreaById(id: string): Promise<Area> {
    const objectId = parseAreaId(id);

    const area = await areas.findOne({ _id: objectId });
    if (!area) {
        throw new Error("Area not found");
    }

    return area;
}

export async function updateArea(
    id: string,
    updateData: UpdateAreaInput
): Promise<Area> {
    const objectId = parseAreaId(id);

    if (!updateData) {
        throw new Error("No fields provided for update");
    }

    const normalizedUpdates: UpdateAreaInput = {};

    if (updateData.name !== undefined) {
        normalizedUpdates.name = requireNonEmptyString(
            updateData.name,
            "Area name is required"
        );
    }

    if (updateData.city !== undefined) {
        normalizedUpdates.city = requireNonEmptyString(
            updateData.city,
            "City is required"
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

    const existingArea = await areas.findOne({ _id: objectId });
    if (!existingArea) {
        throw new Error("Area not found");
    }

    if (
        normalizedUpdates.name !== undefined ||
        normalizedUpdates.city !== undefined
    ) {
        const nextName = normalizedUpdates.name ?? existingArea.name;
        const nextCity = normalizedUpdates.city ?? existingArea.city;

        const duplicateArea = await findDuplicateArea(
            nextName,
            nextCity,
            objectId
        );

        if (duplicateArea) {
            throw new Error(DUPLICATE_AREA_MESSAGE);
        }
    }

    let updatedArea: Area | null;

    try {
        updatedArea = await areas.findOneAndUpdate(
            { _id: objectId },
            { $set: { ...normalizedUpdates, updatedAt: new Date() } },
            { returnDocument: "after" }
        );
    } catch (error) {
        if (isDuplicateKeyError(error)) {
            throw new Error(DUPLICATE_AREA_MESSAGE);
        }

        throw error;
    }

    if (!updatedArea) {
        throw new Error("Area not found");
    }

    return updatedArea;
}

export async function updateAreaStatus(
    id: string,
    statusData: UpdateAreaStatusInput
): Promise<Area> {
    const objectId = parseAreaId(id);

    if (!statusData || typeof statusData.isActive !== "boolean") {
        throw new Error("isActive must be a boolean");
    }

    const updatedArea = await areas.findOneAndUpdate(
        { _id: objectId },
        {
            $set: {
                isActive: statusData.isActive,
                updatedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedArea) {
        throw new Error("Area not found");
    }

    return updatedArea;
}

export async function deleteArea(id: string): Promise<void> {
    const objectId = parseAreaId(id);

    const existingArea = await areas.findOne({ _id: objectId });
    if (!existingArea) {
        throw new Error("Area not found");
    }

    const requestsCollection = db.collection("requests");

    const referencingRequest = await requestsCollection.findOne(
        { "pickup.areaId": objectId },
        { projection: { _id: 1 } }
    );

    if (referencingRequest) {
        throw new Error("Area is referenced by existing collection requests");
    }

    const result = await areas.deleteOne({ _id: objectId });
    if (result.deletedCount === 0) {
        throw new Error("Area not found");
    }

    // Transactions require a replica set deployment. Without them, this
    // check-delete-recheck-and-restore sequence is the safest guard against
    // orphaned references; request creation must also verify the area exists.
    const lateReferencingRequest = await requestsCollection.findOne(
        { "pickup.areaId": objectId },
        { projection: { _id: 1 } }
    );

    if (lateReferencingRequest) {
        await areas.insertOne(existingArea);
        throw new Error("Area is referenced by existing collection requests");
    }
}
