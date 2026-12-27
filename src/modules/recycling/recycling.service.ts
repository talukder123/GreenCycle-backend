import {
    ObjectId,
    type Filter,
    type UpdateFilter,
} from "mongodb";
import {
    buildSearchOrFilter,
    combineFilters,
    escapeRegExp,
    getSearchTerm,
    normalizeListQuery,
    parseQueryEnum,
    parseSort,
} from "../../utils/list-query.js";
import {
    buildPaginationResult,
    parsePagination,
    type PaginatedResult,
} from "../../utils/pagination.js";
import {
    canTransitionRequestStatus,
    requests,
    type RequestDocument,
    type RequestItem,
} from "../requests/requests.model.js";
import * as notificationService from "../notifications/notifications.service.js";
import { recyclingCenters } from "../recyclingCenters/recyclingCenters.model.js";
import {
    users,
    type UserDocument,
} from "../users/users.model.js";
import {
    MAX_RECYCLING_WEIGHT_KG,
    RECYCLING_WEIGHT_PRECISION,
    type NormalizedRecyclingItem,
    type RecyclingRequest,
    type SaveRecyclingInput,
} from "./recycling.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const MAX_RECYCLING_ITEMS = 50;
const MAX_PROCESSING_NOTES_LENGTH = 1000;

const RECYCLING_SORT_FIELD_MAP: Record<string, string> = {
    requestNumber: "requestNumber",
    status: "status",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
    preferredDate: "pickup.preferredDate",
};

function parseRequestId(id: string): ObjectId {
    if (typeof id !== "string" || !OBJECT_ID_PATTERN.test(id.trim())) {
        throw new Error("Invalid request ID");
    }

    return new ObjectId(id.trim());
}

function parseCategoryId(value: unknown): ObjectId {
    if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value.trim())) {
        throw new Error("Invalid category ID");
    }

    return new ObjectId(value.trim());
}

function roundWeight(value: number): number {
    return (
        Math.round(value * 10 ** RECYCLING_WEIGHT_PRECISION) /
        10 ** RECYCLING_WEIGHT_PRECISION
    );
}

function toPrecisionUnits(value: number): number {
    return Math.round(value * 10 ** RECYCLING_WEIGHT_PRECISION);
}

function parseRecyclingWeight(value: unknown, message: string): number {
    if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0
    ) {
        throw new Error(message);
    }

    const weight = roundWeight(value);

    if (weight > MAX_RECYCLING_WEIGHT_KG) {
        throw new Error("Recycling weight must not exceed 10000 kg");
    }

    return weight;
}

function parseOptionalText(
    value: unknown,
    typeMessage: string,
    maxLength: number,
    tooLongMessage: string
): string | null {
    if (value === undefined || value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new Error(typeMessage);
    }

    const trimmed = value.trim();

    if (trimmed.length > maxLength) {
        throw new Error(tooLongMessage);
    }

    return trimmed.length > 0 ? trimmed : null;
}

function parseOptionalRecyclingCenterId(
    value: unknown
): ObjectId | null {
    if (value === undefined || value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new Error("Invalid recycling center ID");
    }

    const trimmed = value.trim();

    if (trimmed.length === 0) {
        return null;
    }

    if (!OBJECT_ID_PATTERN.test(trimmed)) {
        throw new Error("Invalid recycling center ID");
    }

    return new ObjectId(trimmed);
}

async function applyRecyclingCenterSelections(
    items: NormalizedRecyclingItem[]
): Promise<void> {
    const centerIds = items.flatMap((item) =>
        item.recyclingCenterId ? [item.recyclingCenterId] : []
    );

    if (centerIds.length === 0) {
        return;
    }

    const selectedCenters = await recyclingCenters
        .find({ _id: { $in: centerIds }, isActive: true })
        .toArray();
    const centersById = new Map(
        selectedCenters.map((center) => [
            center._id.toHexString(),
            center,
        ])
    );

    for (const item of items) {
        if (!item.recyclingCenterId) {
            continue;
        }

        const center = centersById.get(
            item.recyclingCenterId.toHexString()
        );

        if (!center) {
            throw new Error(
                "Selected recycling center is invalid or inactive"
            );
        }

        item.recyclingCentre = center.name;
    }
}

function parseRecyclingItems(rawItems: unknown): NormalizedRecyclingItem[] {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
        throw new Error("At least one recycling item is required");
    }

    if (rawItems.length > MAX_RECYCLING_ITEMS) {
        throw new Error("Too many recycling items provided");
    }

    const seenCategories = new Set<string>();
    const items: NormalizedRecyclingItem[] = [];

    for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
            throw new Error("Invalid recycling item");
        }

        const item = rawItem as Record<string, unknown>;
        const categoryId = parseCategoryId(item.categoryId);
        const categoryKey = categoryId.toHexString();

        if (seenCategories.has(categoryKey)) {
            throw new Error("Duplicate categories are not allowed");
        }

        seenCategories.add(categoryKey);

        items.push({
            categoryId,
            recyclableWeightKg: parseRecyclingWeight(
                item.recyclableWeightKg,
                "Recyclable weight must be a non-negative number"
            ),
            nonRecyclableWeightKg: parseRecyclingWeight(
                item.nonRecyclableWeightKg,
                "Non-recyclable weight must be a non-negative number"
            ),
            recyclingCentre: null,
            recyclingCenterId: parseOptionalRecyclingCenterId(
                item.recyclingCenterId
            ),
            processingNotes: parseOptionalText(
                item.processingNotes,
                "Processing notes must be a string",
                MAX_PROCESSING_NOTES_LENGTH,
                "Processing notes are too long"
            ),
        });
    }

    return items;
}

function hasValidActualWeight(item: RequestItem): item is RequestItem & {
    actualWeightKg: number;
} {
    return (
        typeof item.actualWeightKg === "number" &&
        Number.isFinite(item.actualWeightKg) &&
        item.actualWeightKg >= 0
    );
}

function weightsMatchActual(
    actualWeightKg: number,
    recyclableWeightKg: number,
    nonRecyclableWeightKg: number
): boolean {
    return (
        toPrecisionUnits(recyclableWeightKg) +
            toPrecisionUnits(nonRecyclableWeightKg) ===
        toPrecisionUnits(actualWeightKg)
    );
}

function isProcessedItemValid(item: RequestItem): boolean {
    if (
        item.processingStatus !== "PROCESSED" ||
        !hasValidActualWeight(item) ||
        typeof item.recyclableWeightKg !== "number" ||
        !Number.isFinite(item.recyclableWeightKg) ||
        item.recyclableWeightKg < 0 ||
        typeof item.nonRecyclableWeightKg !== "number" ||
        !Number.isFinite(item.nonRecyclableWeightKg) ||
        item.nonRecyclableWeightKg < 0
    ) {
        return false;
    }

    return weightsMatchActual(
        item.actualWeightKg,
        item.recyclableWeightKg,
        item.nonRecyclableWeightKg
    );
}

function canViewRecycling(request: RequestDocument): boolean {
    return (
        request.paymentStatus === "PAID" &&
        (request.status === "PAID" || request.status === "COMPLETED")
    );
}

async function findCustomerIdsByName(
    search: string
): Promise<string[]> {
    const trimmed = search.trim();

    if (trimmed.length === 0) {
        return [];
    }

    const matchedUsers = await users
        .find(
            {
                name: {
                    $regex: escapeRegExp(trimmed),
                    $options: "i",
                },
            } as Filter<UserDocument>,
            { projection: { _id: 1, id: 1 } }
        )
        .toArray();
    const ids = new Set<string>();

    for (const user of matchedUsers) {
        if (typeof user.id === "string" && user.id.length > 0) {
            ids.add(user.id);
        }

        if (user._id !== undefined && user._id !== null) {
            ids.add(String(user._id));
        }
    }

    return Array.from(ids);
}

export async function getEligibleRecyclingRequests(
    operatorId: string,
    rawQuery: unknown = {}
): Promise<PaginatedResult<RecyclingRequest>> {
    const query = normalizeListQuery(rawQuery);
    const { page, limit } = parsePagination(query);
    const search = getSearchTerm(query);
    const processingStatus = parseQueryEnum(
        query,
        "processingStatus",
        ["pending", "processed"] as const,
        "Invalid processing status filter"
    );
    const { sortField, sortOrder } = parseSort(
        query,
        RECYCLING_SORT_FIELD_MAP,
        "createdAt",
        -1
    );
    const conditions: Filter<RequestDocument>[] = [
        {
            assignedOperatorId: operatorId,
            status: "PAID",
            paymentStatus: "PAID",
        },
    ];

    if (processingStatus === "pending") {
        conditions.push({
            items: {
                $elemMatch: {
                    processingStatus: { $ne: "PROCESSED" },
                },
            },
        } as Filter<RequestDocument>);
    } else if (processingStatus === "processed") {
        conditions.push({
            "items.0": { $exists: true },
            items: {
                $not: {
                    $elemMatch: {
                        processingStatus: { $ne: "PROCESSED" },
                    },
                },
            },
        } as Filter<RequestDocument>);
    }

    if (search) {
        const customerIds = await findCustomerIdsByName(search);
        const extraClauses: Filter<RequestDocument>[] = [];

        if (customerIds.length > 0) {
            extraClauses.push({
                customerId: { $in: customerIds },
            } as Filter<RequestDocument>);
        }

        conditions.push(
            buildSearchOrFilter<RequestDocument>(
                search,
                ["requestNumber"],
                extraClauses
            )
        );
    }

    const filter = combineFilters(conditions);
    const [items, totalItems] = await Promise.all([
        requests
            .find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        requests.countDocuments(filter),
    ]);

    return buildPaginationResult(items, page, limit, totalItems);
}

export async function getRecyclingRequestById(
    requestId: string,
    operatorId: string
): Promise<RecyclingRequest> {
    const objectId = parseRequestId(requestId);
    const request = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!request) {
        throw new Error("Request not found");
    }

    if (!canViewRecycling(request)) {
        throw new Error("Request is not eligible for recycling");
    }

    return request;
}

export async function saveRecyclingRecords(
    requestId: string,
    operatorId: string,
    recyclingData: SaveRecyclingInput
): Promise<RecyclingRequest> {
    const objectId = parseRequestId(requestId);

    if (
        !recyclingData ||
        typeof recyclingData !== "object" ||
        Array.isArray(recyclingData)
    ) {
        throw new Error("At least one recycling item is required");
    }

    const body = recyclingData as Record<string, unknown>;
    const items = parseRecyclingItems(body.items);

    const existingRequest = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (
        existingRequest.status !== "PAID" ||
        existingRequest.paymentStatus !== "PAID"
    ) {
        throw new Error("Request is not eligible for recycling");
    }

    const requestItemsByCategory = new Map<string, RequestItem>(
        existingRequest.items.map((item) => [
            item.categoryId.toHexString(),
            item,
        ])
    );

    for (const item of items) {
        const existingItem = requestItemsByCategory.get(
            item.categoryId.toHexString()
        );

        if (!existingItem) {
            throw new Error("Selected category is not part of this request");
        }

        if (existingItem.processingStatus === "PROCESSED") {
            throw new Error("One or more categories have already been processed");
        }

        if (!hasValidActualWeight(existingItem)) {
            throw new Error("Request has no recorded actual collected weight");
        }

        if (
            !weightsMatchActual(
                existingItem.actualWeightKg,
                item.recyclableWeightKg,
                item.nonRecyclableWeightKg
            )
        ) {
            throw new Error(
                "Recyclable and non-recyclable weights must equal actual collected weight"
            );
        }
    }

    await applyRecyclingCenterSelections(items);

    const updateSet: Record<string, unknown> = {
        updatedAt: new Date(),
    };
    const arrayFilters: Record<string, unknown>[] = [];
    const pendingConditions: Filter<RequestDocument>[] = [];

    items.forEach((item, index) => {
        const identifier = `item${index}`;

        updateSet[`items.$[${identifier}].recyclableWeightKg`] =
            item.recyclableWeightKg;
        updateSet[`items.$[${identifier}].nonRecyclableWeightKg`] =
            item.nonRecyclableWeightKg;
        updateSet[`items.$[${identifier}].recyclingCentre`] =
            item.recyclingCentre;
        updateSet[`items.$[${identifier}].recyclingCenterId`] =
            item.recyclingCenterId;
        updateSet[`items.$[${identifier}].processingNotes`] =
            item.processingNotes;
        updateSet[`items.$[${identifier}].processingStatus`] = "PROCESSED";

        arrayFilters.push({
            [`${identifier}.categoryId`]: item.categoryId,
        });
        pendingConditions.push({
            items: {
                $elemMatch: {
                    categoryId: item.categoryId,
                    processingStatus: { $ne: "PROCESSED" },
                },
            },
        });
    });

    const filter = {
        _id: objectId,
        assignedOperatorId: operatorId,
        status: "PAID",
        paymentStatus: "PAID",
        $and: pendingConditions,
    } as Filter<RequestDocument>;

    const update = {
        $set: updateSet,
    } as unknown as UpdateFilter<RequestDocument>;

    const updatedRequest = await requests.findOneAndUpdate(filter, update, {
        returnDocument: "after",
        arrayFilters,
    });

    if (!updatedRequest) {
        throw new Error(
            "Recycling records changed concurrently. Please refresh and try again."
        );
    }

    return updatedRequest;
}

export async function completeRecyclingRequest(
    requestId: string,
    operatorId: string
): Promise<RecyclingRequest> {
    const objectId = parseRequestId(requestId);
    const existingRequest = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (existingRequest.status === "COMPLETED") {
        throw new Error("Request is already completed");
    }

    if (
        existingRequest.status !== "PAID" ||
        existingRequest.paymentStatus !== "PAID" ||
        !canTransitionRequestStatus(existingRequest.status, "COMPLETED")
    ) {
        throw new Error("Request is not eligible for completion");
    }

    if (
        existingRequest.items.length === 0 ||
        !existingRequest.items.every(isProcessedItemValid)
    ) {
        throw new Error(
            "All request categories must be processed before completing"
        );
    }

    const now = new Date();
    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: objectId,
            assignedOperatorId: operatorId,
            status: "PAID",
            paymentStatus: "PAID",
            "items.0": { $exists: true },
            $and: [
                {
                    items: {
                        $not: {
                            $elemMatch: {
                                processingStatus: { $ne: "PROCESSED" },
                            },
                        },
                    },
                },
            ],
        } as Filter<RequestDocument>,
        {
            $set: {
                status: "COMPLETED",
                completedAt: now,
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request status changed. Please try again.");
    }

    await notificationService.createNotifications([
        {
            userId: updatedRequest.customerId,
            type: "RECYCLING_COMPLETED",
            title: "Recycling completed",
            message: `Recycling for request ${updatedRequest.requestNumber} has been completed.`,
            relatedRequestId: updatedRequest._id,
        },
    ]);

    return updatedRequest;
}
