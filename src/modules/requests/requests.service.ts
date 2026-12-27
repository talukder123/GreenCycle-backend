import { ObjectId, type Filter } from "mongodb";
import type { AuthenticatedUser } from "../../types/auth.js";
import {
    areas,
    type Area,
} from "../areas/areas.model.js";
import {
    categories,
    type Category,
} from "../categories/categories.model.js";
import {
    operators,
    type OperatorDocument,
} from "../operators/operators.model.js";
import {
    canTransitionRequestStatus,
    getCollectionFinalizationStatus,
    getCollectionRecordingStatus,
    PAYMENT_STATUSES,
    REQUEST_STATUSES,
    requests,
    type AssignOperatorInput,
    type AssignedOperatorSummary,
    type CollectionItemInput,
    type CreateRequestInput,
    type PaymentStatus,
    type PickupDetails,
    type PickupInput,
    type RecordCollectionInput,
    type RequestDetails,
    type RequestDocument,
    type RequestItem,
    type RequestItemInput,
    type RequestStatus,
    type SchedulePickupInput,
    type UpdateRequestInput,
    type UpdateRequestStatusInput,
} from "./requests.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const MAX_ITEMS = 50;
const MAX_WEIGHT_KG = 10000;
const MAX_ADDRESS_LENGTH = 500;
const MAX_TIME_SLOT_LENGTH = 50;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_INSTRUCTIONS_LENGTH = 2000;
const MAX_NOTES_LENGTH = 2000;
const MAX_REJECTION_LENGTH = 1000;
const MAX_IMAGE_URL_LENGTH = 2048;
const MAX_SEARCH_LENGTH = 100;
const MAX_PAGE_LIMIT = 100;

const PROTECTED_REQUEST_FIELDS = [
    "requestNumber",
    "customerId",
    "assignedOperatorId",
    "estimatedFee",
    "finalFee",
    "currency",
    "status",
    "paymentStatus",
    "rejectionReason",
    "collectionProofImageUrl",
    "collectionNotes",
    "collectedAt",
    "paidAt",
    "completedAt",
    "cancelledAt",
    "createdAt",
    "updatedAt",
    "_id",
] as const;

const PROTECTED_PICKUP_FIELDS = [
    "areaNameSnapshot",
    "scheduledDate",
    "scheduledTimeSlot",
] as const;

const SORT_FIELD_MAP: Record<string, string> = {
    createdAt: "createdAt",
    updatedAt: "updatedAt",
    preferredDate: "pickup.preferredDate",
};

type RequestListQuery = Record<string, unknown>;

type RequestListResult = {
    items: RequestDocument[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
};

function hasOwn(target: Record<string, unknown>, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(target, key);
}

function parseObjectId(value: unknown, message: string): ObjectId {
    if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value.trim())) {
        throw new Error(message);
    }

    return new ObjectId(value.trim());
}

function parseRequestId(id: string): ObjectId {
    return parseObjectId(id, "Invalid request ID");
}

function parseOperatorIdValue(body: Record<string, unknown>): string | undefined {
    const hasOperatorId = hasOwn(body, "operatorId");
    const hasAssignedOperatorId = hasOwn(body, "assignedOperatorId");
    const operatorId = body.operatorId;
    const assignedOperatorId = body.assignedOperatorId;

    if (
        hasOperatorId &&
        hasAssignedOperatorId &&
        operatorId !== assignedOperatorId
    ) {
        throw new Error("Conflicting operator IDs were provided");
    }

    const raw = hasOperatorId ? operatorId : hasAssignedOperatorId ? assignedOperatorId : undefined;

    if (raw === undefined || raw === null || raw === "") {
        return undefined;
    }

    if (typeof raw !== "string" || !OBJECT_ID_PATTERN.test(raw.trim())) {
        throw new Error("Invalid operator ID");
    }

    return raw.trim();
}

function requireOperatorId(body: Record<string, unknown>): string {
    const operatorId = parseOperatorIdValue(body);

    if (!operatorId) {
        throw new Error("Operator ID is required");
    }

    return operatorId;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function roundWeight(value: number): number {
    return Math.round(value * 1000) / 1000;
}

function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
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

function parseImageUrl(value: unknown): string | null {
    if (value === undefined || value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new Error("Image URL must be a valid URL");
    }

    const image = value.trim();

    if (image.length === 0) {
        return null;
    }

    if (image.length > MAX_IMAGE_URL_LENGTH) {
        throw new Error("Image URL is too long");
    }

    try {
        const url = new URL(image);

        if (url.protocol !== "http:" && url.protocol !== "https:") {
            throw new Error("Image URL must be a valid URL");
        }
    } catch {
        throw new Error("Image URL must be a valid URL");
    }

    return image;
}

function parseDateValue(
    value: unknown,
    invalidMessage: string,
    mustNotBePast: boolean,
    pastMessage: string
): Date {
    let date: Date;

    if (value instanceof Date) {
        date = new Date(value);
    } else if (typeof value === "string") {
        const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());

        date = dateOnlyMatch
            ? new Date(
                Number(dateOnlyMatch[1]),
                Number(dateOnlyMatch[2]) - 1,
                Number(dateOnlyMatch[3])
            )
            : new Date(value);

        if (
            dateOnlyMatch &&
            (date.getFullYear() !== Number(dateOnlyMatch[1]) ||
                date.getMonth() !== Number(dateOnlyMatch[2]) - 1 ||
                date.getDate() !== Number(dateOnlyMatch[3]))
        ) {
            throw new Error(invalidMessage);
        }
    } else {
        throw new Error(invalidMessage);
    }

    if (Number.isNaN(date.getTime())) {
        throw new Error(invalidMessage);
    }

    if (mustNotBePast) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (date < today) {
            throw new Error(pastMessage);
        }
    }

    return date;
}

function parseWeight(
    value: unknown,
    positiveMessage: string
): number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(positiveMessage);
    }

    const weight = roundWeight(value);

    if (weight <= 0) {
        throw new Error(positiveMessage);
    }

    if (weight > MAX_WEIGHT_KG) {
        throw new Error("Weight must not exceed 10000 kg");
    }

    return weight;
}

async function resolveActiveArea(areaId: ObjectId): Promise<Area> {
    const area = await areas.findOne({ _id: areaId });

    if (!area || area.isActive !== true) {
        throw new Error("Selected service area is invalid or inactive");
    }

    return area;
}

async function resolveActiveOperator(operatorId: string): Promise<void> {
    const objectId = new ObjectId(operatorId);
    const operator = await operators.findOne(
        {
            $and: [
                {
                    $or: [
                        { _id: objectId },
                        { id: operatorId },
                    ],
                },
                { role: "operator" },
            ],
        } as Filter<OperatorDocument>,
        { projection: { _id: 1, isBlocked: 1 } }
    );

    if (!operator || operator.isBlocked) {
        throw new Error("Selected operator is invalid or unavailable");
    }
}

async function getAssignedOperatorSummary(
    operatorId: string | null
): Promise<AssignedOperatorSummary | null> {
    if (!operatorId) {
        return null;
    }

    const orClauses: Record<string, unknown>[] = [{ id: operatorId }];

    if (OBJECT_ID_PATTERN.test(operatorId)) {
        orClauses.push({ _id: new ObjectId(operatorId) });
    } else {
        orClauses.push({ _id: operatorId });
    }

    const operator = await operators.findOne(
        {
            $and: [
                { $or: orClauses },
                { role: "operator" },
            ],
        } as Filter<OperatorDocument>,
        {
            projection: {
                _id: 1,
                id: 1,
                name: 1,
                phone: 1,
            },
        }
    );

    if (!operator) {
        return null;
    }

    const id =
        typeof operator.id === "string" && operator.id.length > 0
            ? operator.id
            : operator._id !== undefined && operator._id !== null
                ? String(operator._id)
                : operatorId;

    return {
        id,
        name: typeof operator.name === "string" ? operator.name : "",
        phone: typeof operator.phone === "string" ? operator.phone : "",
    };
}

function parseRequestItems(rawItems: unknown): {
    categoryId: ObjectId;
    estimatedWeightKg: number;
}[] {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
        throw new Error("At least one waste category is required");
    }

    if (rawItems.length > MAX_ITEMS) {
        throw new Error("Too many waste categories selected");
    }

    const seenCategoryIds = new Set<string>();
    const parsedItems: {
        categoryId: ObjectId;
        estimatedWeightKg: number;
    }[] = [];

    for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
            throw new Error("Invalid request item");
        }

        const item = rawItem as Record<string, unknown>;
        const categoryId = parseObjectId(item.categoryId, "Invalid category ID");
        const categoryKey = categoryId.toHexString();

        if (seenCategoryIds.has(categoryKey)) {
            throw new Error("Duplicate categories are not allowed");
        }

        seenCategoryIds.add(categoryKey);

        parsedItems.push({
            categoryId,
            estimatedWeightKg: parseWeight(
                item.estimatedWeightKg,
                "Estimated weight must be a positive number"
            ),
        });
    }

    return parsedItems;
}

async function buildRequestItems(rawItems: unknown): Promise<{
    items: RequestItem[];
    estimatedFee: number;
}> {
    const parsedItems = parseRequestItems(rawItems);
    const categoryIds = parsedItems.map((item) => item.categoryId);
    const foundCategories = await categories
        .find({ _id: { $in: categoryIds }, isActive: true })
        .toArray();

    if (foundCategories.length !== categoryIds.length) {
        throw new Error("One or more selected categories are invalid or inactive");
    }

    const categoryMap = new Map<string, Category>(
        foundCategories.map((category) => [category._id.toHexString(), category])
    );

    let estimatedFee = 0;
    const items: RequestItem[] = parsedItems.map((item) => {
        const category = categoryMap.get(item.categoryId.toHexString());

        if (
            !category ||
            typeof category.pricePerKg !== "number" ||
            !Number.isFinite(category.pricePerKg) ||
            category.pricePerKg < 0
        ) {
            throw new Error("Selected category pricing is invalid");
        }

        estimatedFee += item.estimatedWeightKg * category.pricePerKg;

        return {
            categoryId: item.categoryId,
            categoryNameSnapshot: category.name,
            pricePerKgSnapshot: category.pricePerKg,
            estimatedWeightKg: item.estimatedWeightKg,
            actualWeightKg: null,
            recyclableWeightKg: null,
            nonRecyclableWeightKg: null,
            recyclingCentre: null,
            processingNotes: null,
            processingStatus: "PENDING",
        };
    });

    return { items, estimatedFee: roundMoney(estimatedFee) };
}

async function buildPickupForCreate(rawPickup: unknown): Promise<PickupDetails> {
    if (!rawPickup || typeof rawPickup !== "object" || Array.isArray(rawPickup)) {
        throw new Error("Pickup details are required");
    }

    const pickup = rawPickup as Record<string, unknown>;
    const address = requireText(
        pickup.address,
        "Pickup address is required",
        MAX_ADDRESS_LENGTH,
        "Pickup address is too long"
    );
    const areaId = parseObjectId(pickup.areaId, "Invalid area ID");
    const area = await resolveActiveArea(areaId);
    const preferredDate = parseDateValue(
        pickup.preferredDate,
        "Preferred pickup date is invalid",
        true,
        "Preferred pickup date cannot be in the past"
    );
    const preferredTimeSlot = requireText(
        pickup.preferredTimeSlot,
        "Preferred pickup time slot is required",
        MAX_TIME_SLOT_LENGTH,
        "Preferred pickup time slot is too long"
    );
    const instructions =
        parseOptionalText(
            pickup.instructions,
            "Pickup instructions must be a string",
            MAX_INSTRUCTIONS_LENGTH,
            "Pickup instructions are too long"
        ) ?? "";

    return {
        address,
        areaId: area._id,
        areaNameSnapshot: area.name,
        preferredDate,
        preferredTimeSlot,
        scheduledDate: null,
        scheduledTimeSlot: null,
        instructions,
    };
}

async function buildPickupForUpdate(
    rawPickup: unknown,
    existingPickup: PickupDetails
): Promise<PickupDetails> {
    if (!rawPickup || typeof rawPickup !== "object" || Array.isArray(rawPickup)) {
        throw new Error("Invalid pickup details");
    }

    const pickup = rawPickup as Record<string, unknown>;

    for (const field of PROTECTED_PICKUP_FIELDS) {
        if (hasOwn(pickup, field)) {
            throw new Error("Protected pickup fields cannot be updated");
        }
    }

    const updatedPickup: PickupDetails = { ...existingPickup };

    if (hasOwn(pickup, "address")) {
        updatedPickup.address = requireText(
            pickup.address,
            "Pickup address is required",
            MAX_ADDRESS_LENGTH,
            "Pickup address is too long"
        );
    }

    if (hasOwn(pickup, "areaId")) {
        const areaId = parseObjectId(pickup.areaId, "Invalid area ID");
        const area = await resolveActiveArea(areaId);
        updatedPickup.areaId = area._id;
        updatedPickup.areaNameSnapshot = area.name;
    }

    if (hasOwn(pickup, "preferredDate")) {
        updatedPickup.preferredDate = parseDateValue(
            pickup.preferredDate,
            "Preferred pickup date is invalid",
            true,
            "Preferred pickup date cannot be in the past"
        );
    }

    if (hasOwn(pickup, "preferredTimeSlot")) {
        updatedPickup.preferredTimeSlot = requireText(
            pickup.preferredTimeSlot,
            "Preferred pickup time slot is required",
            MAX_TIME_SLOT_LENGTH,
            "Preferred pickup time slot is too long"
        );
    }

    if (hasOwn(pickup, "instructions")) {
        updatedPickup.instructions =
            parseOptionalText(
                pickup.instructions,
                "Pickup instructions must be a string",
                MAX_INSTRUCTIONS_LENGTH,
                "Pickup instructions are too long"
            ) ?? "";
    }

    return updatedPickup;
}

function parsePagination(query: RequestListQuery): {
    page: number;
    limit: number;
} {
    const rawPage = query.page;
    const rawLimit = query.limit;
    let page = 1;
    let limit = 10;

    if (rawPage !== undefined) {
        if (typeof rawPage !== "string" || !/^\d+$/.test(rawPage)) {
            throw new Error("Invalid page number");
        }

        page = Number(rawPage);

        if (page < 1) {
            throw new Error("Invalid page number");
        }
    }

    if (rawLimit !== undefined) {
        if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
            throw new Error("Limit must be between 1 and 100");
        }

        limit = Number(rawLimit);

        if (limit < 1 || limit > MAX_PAGE_LIMIT) {
            throw new Error("Limit must be between 1 and 100");
        }
    }

    return { page, limit };
}

function buildListFilter(
    baseFilter: Filter<RequestDocument>,
    query: RequestListQuery
): { filter: Filter<RequestDocument>; sortField: string; sortOrder: 1 | -1 } {
    const conditions: Filter<RequestDocument>[] = [];

    if (Object.keys(baseFilter).length > 0) {
        conditions.push(baseFilter);
    }

    const rawStatus = query.status;

    if (rawStatus !== undefined && rawStatus !== "") {
        if (
            typeof rawStatus !== "string" ||
            !(REQUEST_STATUSES as readonly string[]).includes(rawStatus)
        ) {
            throw new Error("Invalid request status filter");
        }

        conditions.push({ status: rawStatus as RequestStatus });
    }

    const rawPaymentStatus = query.paymentStatus;

    if (rawPaymentStatus !== undefined && rawPaymentStatus !== "") {
        if (
            typeof rawPaymentStatus !== "string" ||
            !(PAYMENT_STATUSES as readonly string[]).includes(rawPaymentStatus)
        ) {
            throw new Error("Invalid payment status filter");
        }

        conditions.push({ paymentStatus: rawPaymentStatus as PaymentStatus });
    }

    const rawAreaId = query.areaId;

    if (rawAreaId !== undefined && rawAreaId !== "") {
        const areaId = parseObjectId(rawAreaId, "Invalid area ID");
        conditions.push({ "pickup.areaId": areaId });
    }

    const rawSearch = query.search;

    if (rawSearch !== undefined && rawSearch !== "") {
        if (typeof rawSearch !== "string") {
            throw new Error("Invalid search filter");
        }

        const search = rawSearch.trim();

        if (search.length > MAX_SEARCH_LENGTH) {
            throw new Error("Search term is too long");
        }

        if (search.length > 0) {
            conditions.push({
                requestNumber: {
                    $regex: escapeRegExp(search),
                    $options: "i",
                },
            });
        }
    }

    const rangeFilter: Record<string, unknown> = {};
    const rawFromDate = query.fromDate;
    const rawToDate = query.toDate;

    if (rawFromDate !== undefined && rawFromDate !== "") {
        rangeFilter.$gte = parseDateValue(
            rawFromDate,
            "Invalid date filter",
            false,
            "Invalid date filter"
        );
    }

    if (rawToDate !== undefined && rawToDate !== "") {
        rangeFilter.$lte = parseDateValue(
            rawToDate,
            "Invalid date filter",
            false,
            "Invalid date filter"
        );
    }

    if (
        rangeFilter.$gte instanceof Date &&
        rangeFilter.$lte instanceof Date &&
        rangeFilter.$gte > rangeFilter.$lte
    ) {
        throw new Error("Invalid date range");
    }

    if (Object.keys(rangeFilter).length > 0) {
        conditions.push({ createdAt: rangeFilter });
    }

    const rawSortBy = query.sortBy;
    let sortField = "createdAt";

    if (rawSortBy !== undefined && rawSortBy !== "") {
        if (typeof rawSortBy !== "string" || !SORT_FIELD_MAP[rawSortBy]) {
            throw new Error("Invalid sort field");
        }

        sortField = SORT_FIELD_MAP[rawSortBy];
    }

    const rawSortOrder = query.sortOrder;
    let sortOrder: 1 | -1 = -1;

    if (rawSortOrder !== undefined && rawSortOrder !== "") {
        if (rawSortOrder === "asc") {
            sortOrder = 1;
        } else if (rawSortOrder === "desc") {
            sortOrder = -1;
        } else {
            throw new Error("Invalid sort order");
        }
    }

    const filter: Filter<RequestDocument> =
        conditions.length === 0
            ? {}
            : conditions.length === 1
                ? conditions[0]!
                : { $and: conditions };

    return { filter, sortField, sortOrder };
}

async function listRequests(
    baseFilter: Filter<RequestDocument>,
    rawQuery: unknown
): Promise<RequestListResult> {
    const query: RequestListQuery =
        rawQuery && typeof rawQuery === "object" && !Array.isArray(rawQuery)
            ? (rawQuery as RequestListQuery)
            : {};

    const { page, limit } = parsePagination(query);
    const { filter, sortField, sortOrder } = buildListFilter(baseFilter, query);

    const [items, totalItems] = await Promise.all([
        requests
            .find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        requests.countDocuments(filter),
    ]);

    return {
        items,
        page,
        limit,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
    };
}

export async function createRequest(
    customerId: string,
    requestData: CreateRequestInput
): Promise<RequestDocument> {
    if (typeof customerId !== "string" || customerId.trim().length === 0) {
        throw new Error("Authentication is required.");
    }

    if (
        !requestData ||
        typeof requestData !== "object" ||
        Array.isArray(requestData)
    ) {
        throw new Error("At least one waste category is required");
    }

    const body = requestData as Record<string, unknown>;
    const { items, estimatedFee } = await buildRequestItems(body.items);
    const pickup = await buildPickupForCreate(body.pickup);
    const description =
        parseOptionalText(
            body.description,
            "Description must be a string",
            MAX_DESCRIPTION_LENGTH,
            "Description is too long"
        ) ?? "";
    const wasteImageUrl = parseImageUrl(body.wasteImageUrl);

    const requestId = new ObjectId();
    const now = new Date();
    const request: RequestDocument = {
        _id: requestId,
        requestNumber: `GC-${now.getFullYear()}-${requestId.toHexString().toUpperCase()}`,
        customerId,
        assignedOperatorId: null,
        items,
        pickup,
        description,
        wasteImageUrl,
        collectionProofImageUrl: null,
        collectionNotes: null,
        estimatedFee,
        finalFee: null,
        currency: "BDT",
        status: "REQUESTED",
        paymentStatus: "UNPAID",
        rejectionReason: null,
        collectedAt: null,
        paidAt: null,
        completedAt: null,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
    };

    await requests.insertOne(request);

    return request;
}

export async function getMyRequests(
    customerId: string,
    query: unknown
): Promise<RequestListResult> {
    return listRequests({ customerId }, query);
}

export async function getAllRequests(
    query: unknown
): Promise<RequestListResult> {
    return listRequests({}, query);
}

export async function getAssignedRequests(
    operatorId: string,
    query: unknown
): Promise<RequestListResult> {
    return listRequests({ assignedOperatorId: operatorId }, query);
}

export async function getRequestById(
    requestId: string,
    user: AuthenticatedUser
): Promise<RequestDetails> {
    const objectId = parseRequestId(requestId);

    const filter: Filter<RequestDocument> =
        user.role === "admin"
            ? { _id: objectId }
            : user.role === "operator"
                ? { _id: objectId, assignedOperatorId: user.id }
                : { _id: objectId, customerId: user.id };

    const request = await requests.findOne(filter);

    if (!request) {
        throw new Error("Request not found");
    }

    const assignedOperator = await getAssignedOperatorSummary(
        request.assignedOperatorId
    );

    return { ...request, assignedOperator };
}

export async function getAssignedRequestById(
    requestId: string,
    operatorId: string
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);
    const request = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!request) {
        throw new Error("Request not found");
    }

    return request;
}

export async function updateRequest(
    requestId: string,
    customerId: string,
    updateData: UpdateRequestInput
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);

    if (
        !updateData ||
        typeof updateData !== "object" ||
        Array.isArray(updateData)
    ) {
        throw new Error("No valid fields provided for update");
    }

    const body = updateData as Record<string, unknown>;

    for (const field of PROTECTED_REQUEST_FIELDS) {
        if (hasOwn(body, field)) {
            throw new Error("Protected request fields cannot be updated");
        }
    }

    const existingRequest = await requests.findOne({
        _id: objectId,
        customerId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (existingRequest.status !== "REQUESTED") {
        throw new Error("Only pending requests can be updated");
    }

    const updates: Record<string, unknown> = {};

    if (hasOwn(body, "items")) {
        const { items, estimatedFee } = await buildRequestItems(body.items);
        updates.items = items;
        updates.estimatedFee = estimatedFee;
    }

    if (hasOwn(body, "pickup")) {
        updates.pickup = await buildPickupForUpdate(
            body.pickup,
            existingRequest.pickup
        );
    }

    if (hasOwn(body, "description")) {
        updates.description =
            parseOptionalText(
                body.description,
                "Description must be a string",
                MAX_DESCRIPTION_LENGTH,
                "Description is too long"
            ) ?? "";
    }

    if (hasOwn(body, "wasteImageUrl")) {
        updates.wasteImageUrl = parseImageUrl(body.wasteImageUrl);
    }

    if (Object.keys(updates).length === 0) {
        throw new Error("No valid fields provided for update");
    }

    updates.updatedAt = new Date();

    const updatedRequest = await requests.findOneAndUpdate(
        { _id: objectId, customerId, status: "REQUESTED" },
        { $set: updates },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request is no longer editable");
    }

    return updatedRequest;
}

export async function cancelRequest(
    requestId: string,
    customerId: string
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);
    const existingRequest = await requests.findOne({
        _id: objectId,
        customerId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (!canTransitionRequestStatus(existingRequest.status, "CANCELLED")) {
        throw new Error("Request cannot be cancelled at this stage");
    }

    const now = new Date();
    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: objectId,
            customerId,
            status: existingRequest.status,
        },
        {
            $set: {
                status: "CANCELLED",
                cancelledAt: now,
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request status changed. Please try again.");
    }

    return updatedRequest;
}

export async function updateRequestStatus(
    requestId: string,
    statusData: UpdateRequestStatusInput
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);

    if (!statusData || typeof statusData !== "object" || Array.isArray(statusData)) {
        throw new Error("Status must be APPROVED or REJECTED");
    }

    const body = statusData as Record<string, unknown>;
    const targetStatus = body.status;

    if (targetStatus !== "APPROVED" && targetStatus !== "REJECTED") {
        throw new Error("Status must be APPROVED or REJECTED");
    }

    const existingRequest = await requests.findOne({ _id: objectId });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (!canTransitionRequestStatus(existingRequest.status, targetStatus)) {
        throw new Error("Request status transition is not allowed");
    }

    if (targetStatus === "REJECTED") {
        const rejectionReason = requireText(
            body.rejectionReason,
            "Rejection reason is required",
            MAX_REJECTION_LENGTH,
            "Rejection reason is too long"
        );

        const updatedRequest = await requests.findOneAndUpdate(
            { _id: objectId, status: existingRequest.status },
            {
                $set: {
                    status: "REJECTED",
                    rejectionReason,
                    updatedAt: new Date(),
                },
            },
            { returnDocument: "after" }
        );

        if (!updatedRequest) {
            throw new Error("Request status changed. Please try again.");
        }

        return updatedRequest;
    }

    const operatorId = parseOperatorIdValue(body);

    if (operatorId) {
        await resolveActiveOperator(operatorId);
    }

    const $set: Record<string, unknown> = {
        status: "APPROVED",
        rejectionReason: null,
        updatedAt: new Date(),
    };

    if (operatorId) {
        $set.assignedOperatorId = operatorId;
    }

    const updatedRequest = await requests.findOneAndUpdate(
        { _id: objectId, status: existingRequest.status },
        { $set },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request status changed. Please try again.");
    }

    return updatedRequest;
}

export async function assignOperator(
    requestId: string,
    assignData: AssignOperatorInput
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);

    if (!assignData || typeof assignData !== "object" || Array.isArray(assignData)) {
        throw new Error("Operator ID is required");
    }

    const body = assignData as Record<string, unknown>;
    const operatorId = requireOperatorId(body);

    await resolveActiveOperator(operatorId);

    const existingRequest = await requests.findOne({ _id: objectId });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (
        existingRequest.status !== "APPROVED" &&
        existingRequest.status !== "SCHEDULED"
    ) {
        throw new Error("Operator can only be assigned before collection begins");
    }

    const updatedRequest = await requests.findOneAndUpdate(
        { _id: objectId, status: existingRequest.status },
        {
            $set: {
                assignedOperatorId: operatorId,
                updatedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request status changed. Please try again.");
    }

    return updatedRequest;
}

export async function schedulePickup(
    requestId: string,
    operatorId: string,
    scheduleData: SchedulePickupInput
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);

    if (
        !scheduleData ||
        typeof scheduleData !== "object" ||
        Array.isArray(scheduleData)
    ) {
        throw new Error("Scheduled pickup date is invalid");
    }

    const body = scheduleData as Record<string, unknown>;
    const scheduledDate = parseDateValue(
        body.scheduledDate,
        "Scheduled pickup date is invalid",
        true,
        "Scheduled pickup date cannot be in the past"
    );
    const scheduledTimeSlot = requireText(
        body.scheduledTimeSlot,
        "Scheduled pickup time slot is required",
        MAX_TIME_SLOT_LENGTH,
        "Scheduled pickup time slot is too long"
    );

    const existingRequest = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (!canTransitionRequestStatus(existingRequest.status, "SCHEDULED")) {
        throw new Error("Request is not eligible for scheduling");
    }

    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: objectId,
            assignedOperatorId: operatorId,
            status: "APPROVED",
        },
        {
            $set: {
                status: "SCHEDULED",
                "pickup.scheduledDate": scheduledDate,
                "pickup.scheduledTimeSlot": scheduledTimeSlot,
                updatedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request status changed. Please try again.");
    }

    return updatedRequest;
}

export async function recordCollection(
    requestId: string,
    operatorId: string,
    collectionData: RecordCollectionInput
): Promise<RequestDocument> {
    const objectId = parseRequestId(requestId);

    if (
        !collectionData ||
        typeof collectionData !== "object" ||
        Array.isArray(collectionData)
    ) {
        throw new Error("Actual weights for all request categories are required");
    }

    const body = collectionData as Record<string, unknown>;
    const existingRequest = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    const collectionRecordedStatus = getCollectionRecordingStatus(
        existingRequest.status
    );

    if (!collectionRecordedStatus) {
        throw new Error("Request is not eligible for collection");
    }

    const finalizationStatus = getCollectionFinalizationStatus(
        collectionRecordedStatus
    );

    if (!finalizationStatus) {
        throw new Error("Request is not eligible for collection");
    }

    const rawItems = body.items;

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
        throw new Error("Actual weights for all request categories are required");
    }

    if (rawItems.length !== existingRequest.items.length) {
        throw new Error("Actual weights must be provided for every request category");
    }

    const weightsByCategory = new Map<string, number>();

    for (const rawItem of rawItems as CollectionItemInput[]) {
        if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
            throw new Error("Invalid collection item");
        }

        const item = rawItem as unknown as Record<string, unknown>;
        const categoryId = parseObjectId(item.categoryId, "Invalid category ID");
        const categoryKey = categoryId.toHexString();

        if (weightsByCategory.has(categoryKey)) {
            throw new Error("Duplicate categories are not allowed");
        }

        weightsByCategory.set(
            categoryKey,
            parseWeight(item.actualWeightKg, "Actual weight must be a positive number")
        );
    }

    let finalFee = 0;
    const updatedItems: RequestItem[] = existingRequest.items.map((item) => {
        const actualWeightKg = weightsByCategory.get(item.categoryId.toHexString());

        if (actualWeightKg === undefined) {
            throw new Error("Actual weights must be provided for every request category");
        }

        finalFee += actualWeightKg * item.pricePerKgSnapshot;

        return {
            ...item,
            actualWeightKg,
        };
    });

    const collectionProofImageUrl = hasOwn(body, "collectionProofImageUrl")
        ? parseImageUrl(body.collectionProofImageUrl)
        : existingRequest.collectionProofImageUrl;
    const collectionNotes = hasOwn(body, "collectionNotes")
        ? parseOptionalText(
            body.collectionNotes,
            "Collection notes must be a string",
            MAX_NOTES_LENGTH,
            "Collection notes are too long"
        )
        : existingRequest.collectionNotes;
    const collectedAt = hasOwn(body, "collectedAt")
        ? parseDateValue(
            body.collectedAt,
            "Collected date is invalid",
            false,
            "Collected date is invalid"
        )
        : new Date();

    const recordedAt = new Date();

    const recordedRequest = await requests.findOneAndUpdate(
        {
            _id: objectId,
            assignedOperatorId: operatorId,
            status: "SCHEDULED",
        },
        {
            $set: {
                items: updatedItems,
                collectionProofImageUrl,
                collectionNotes,
                collectedAt,
                status: collectionRecordedStatus,
                updatedAt: recordedAt,
            },
        },
        { returnDocument: "after" }
    );

    if (!recordedRequest) {
        throw new Error("Request is not eligible for collection");
    }

    const finalizedRequest = await requests.findOneAndUpdate(
        {
            _id: objectId,
            assignedOperatorId: operatorId,
            status: collectionRecordedStatus,
        },
        {
            $set: {
                finalFee: roundMoney(finalFee),
                status: finalizationStatus,
                updatedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!finalizedRequest) {
        throw new Error("Request status changed. Please try again.");
    }

    return finalizedRequest;
}
