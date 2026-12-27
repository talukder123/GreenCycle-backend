import { MongoServerError, ObjectId, type Filter } from "mongodb";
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
    recyclingCenters,
    type CreateRecyclingCenterInput,
    type RecyclingCenter,
    type UpdateRecyclingCenterInput,
    type UpdateRecyclingCenterStatusInput,
} from "./recyclingCenters.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const MAX_NAME_LENGTH = 100;
const MAX_LOCATION_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 1000;
const DUPLICATE_NAME_MESSAGE =
    "A recycling center with this name already exists";

const RECYCLING_CENTER_SORT_FIELD_MAP: Record<string, string> = {
    name: "name",
    location: "location",
    description: "description",
    isActive: "isActive",
    status: "isActive",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
};

function parseRecyclingCenterId(id: string): ObjectId {
    if (typeof id !== "string" || !OBJECT_ID_PATTERN.test(id.trim())) {
        throw new Error("Invalid recycling center ID");
    }

    return new ObjectId(id.trim());
}

function isDuplicateKeyError(error: unknown): boolean {
    return error instanceof MongoServerError && error.code === 11000;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildNormalizedNameRegExp(name: string): string {
    return name
        .trim()
        .split(/\s+/)
        .map(escapeRegExp)
        .join("\\s+");
}

async function findDuplicateRecyclingCenter(
    name: string,
    excludeId?: ObjectId
): Promise<RecyclingCenter | null> {
    const filter: Filter<RecyclingCenter> = {
        name: {
            $regex: `^${buildNormalizedNameRegExp(name)}$`,
            $options: "i",
        },
    };

    if (excludeId) {
        filter._id = { $ne: excludeId };
    }

    return recyclingCenters.findOne(filter);
}

function requireText(
    value: unknown,
    requiredMessage: string,
    maxLength: number,
    tooLongMessage: string
): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(requiredMessage);
    }

    const trimmed = value.trim();

    if (trimmed.length > maxLength) {
        throw new Error(tooLongMessage);
    }

    return trimmed;
}

export async function createRecyclingCenter(
    centerData: CreateRecyclingCenterInput
): Promise<RecyclingCenter> {
    if (!centerData) {
        throw new Error("Recycling center name is required");
    }

    const name = requireText(
        centerData.name,
        "Recycling center name is required",
        MAX_NAME_LENGTH,
        "Recycling center name must be 100 characters or fewer"
    );
    const location = requireText(
        centerData.location,
        "Location is required",
        MAX_LOCATION_LENGTH,
        "Location must be 200 characters or fewer"
    );
    const description = requireText(
        centerData.description,
        "Description is required",
        MAX_DESCRIPTION_LENGTH,
        "Description must be 1000 characters or fewer"
    );

    const existingCenter = await findDuplicateRecyclingCenter(name);
    if (existingCenter) {
        throw new Error(DUPLICATE_NAME_MESSAGE);
    }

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

    try {
        await recyclingCenters.insertOne(newCenter);
    } catch (error) {
        if (isDuplicateKeyError(error)) {
            throw new Error(DUPLICATE_NAME_MESSAGE);
        }

        throw error;
    }

    return newCenter;
}

export async function getAllRecyclingCenters(
    rawQuery: unknown = {}
): Promise<PaginatedResult<RecyclingCenter>> {
    const query = normalizeListQuery(rawQuery);
    const { page, limit } = parsePagination(query);
    const search = getSearchTerm(query);
    const status = parseActiveStatusFilter(
        query,
        "Invalid recycling center status filter"
    );
    const { sortField, sortOrder } = parseSort(
        query,
        RECYCLING_CENTER_SORT_FIELD_MAP,
        "name",
        1
    );
    const conditions: Filter<RecyclingCenter>[] = [];

    if (status === "active") {
        conditions.push({ isActive: true });
    } else if (status === "inactive") {
        conditions.push({ isActive: { $ne: true } });
    }

    if (search) {
        conditions.push(
            buildSearchOrFilter<RecyclingCenter>(search, [
                "name",
                "location",
                "description",
            ])
        );
    }

    const filter = combineFilters(conditions);
    const [items, totalItems] = await Promise.all([
        recyclingCenters
            .find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        recyclingCenters.countDocuments(filter),
    ]);

    return buildPaginationResult(items, page, limit, totalItems);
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
        normalizedUpdates.name = requireText(
            updateData.name,
            "Recycling center name is required",
            MAX_NAME_LENGTH,
            "Recycling center name must be 100 characters or fewer"
        );
    }

    if (updateData.location !== undefined) {
        normalizedUpdates.location = requireText(
            updateData.location,
            "Location is required",
            MAX_LOCATION_LENGTH,
            "Location must be 200 characters or fewer"
        );
    }

    if (updateData.description !== undefined) {
        normalizedUpdates.description = requireText(
            updateData.description,
            "Description is required",
            MAX_DESCRIPTION_LENGTH,
            "Description must be 1000 characters or fewer"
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

    if (normalizedUpdates.name !== undefined) {
        const duplicateCenter = await findDuplicateRecyclingCenter(
            normalizedUpdates.name,
            objectId
        );

        if (duplicateCenter) {
            throw new Error(DUPLICATE_NAME_MESSAGE);
        }
    }

    let updatedCenter: RecyclingCenter | null;

    try {
        updatedCenter = await recyclingCenters.findOneAndUpdate(
            { _id: objectId },
            { $set: { ...normalizedUpdates, updatedAt: new Date() } },
            { returnDocument: "after" }
        );
    } catch (error) {
        if (isDuplicateKeyError(error)) {
            throw new Error(DUPLICATE_NAME_MESSAGE);
        }

        throw error;
    }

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
