import { ObjectId, type Filter } from "mongodb";
import type { AuthenticatedUser } from "../../types/auth.js";
import { isTrustedUploadedImageUrl } from "../../utils/image-url.js";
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
import { transactions } from "../payments/payments.model.js";
import * as notificationService from "../notifications/notifications.service.js";
import {
    users,
    type UserDocument,
} from "../users/users.model.js";
import {
    canTransitionRequestStatus,
    getCollectionFinalizationStatus,
    getCollectionRecordingStatus,
    PAYMENT_STATUSES,
    REQUEST_STATUSES,
    requests,
    type AdminRequestListResult,
    type AssignOperatorInput,
    type AssignedOperatorSummary,
    type CollectionItemInput,
    type CreateRequestInput,
    type OperatorAssignedRequestDetails,
    type OperatorAssignedRequestListResult,
    type OperatorCustomerSummary,
    type OperatorRequestDetails,
    type PaymentStatus,
    type PickupDetails,
    type PickupInput,
    type RecordCollectionInput,
    type RequestCustomerSummary,
    type RequestDetails,
    type RequestDocument,
    type RequestItem,
    type RequestItemInput,
    type RequestPaymentSummary,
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

export function parseImageUrl(
    value: unknown,
    existingImage: string | null = null
): string | null {
    if (value === undefined || value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new Error("Image URL must be a valid uploaded image URL");
    }

    const image = value.trim();

    if (image.length === 0) {
        return null;
    }

    if (
        existingImage !== null &&
        image === existingImage.trim()
    ) {
        return image;
    }

    if (image.length > MAX_IMAGE_URL_LENGTH) {
        throw new Error("Image URL is too long");
    }

    if (!isTrustedUploadedImageUrl(image)) {
        throw new Error("Image URL must be a valid uploaded image URL");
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

type ActiveOperatorInfo = {
    id: string;
    name: string;
};

async function resolveActiveOperator(
    operatorId: string
): Promise<ActiveOperatorInfo> {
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
        {
            projection: {
                _id: 1,
                id: 1,
                name: 1,
                isBlocked: 1,
            },
        }
    );

    if (!operator || operator.isBlocked) {
        throw new Error("Selected operator is invalid or unavailable");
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
    };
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

function buildUserLookupFilter(
    userId: string
): Filter<UserDocument> {
    const orClauses: Record<string, unknown>[] = [{ id: userId }];

    if (OBJECT_ID_PATTERN.test(userId)) {
        orClauses.push({ _id: new ObjectId(userId) });
    } else {
        orClauses.push({ _id: userId });
    }

    return { $or: orClauses } as Filter<UserDocument>;
}

function toCustomerSummary(
    user: UserDocument,
    fallbackId: string
): RequestCustomerSummary {
    const id =
        typeof user.id === "string" && user.id.length > 0
            ? user.id
            : user._id !== undefined && user._id !== null
                ? String(user._id)
                : fallbackId;

    return {
        id,
        name: typeof user.name === "string" ? user.name : "",
        email: typeof user.email === "string" ? user.email : "",
        phone: typeof user.phone === "string" ? user.phone : "",
    };
}

async function getCustomerSummary(
    customerId: string
): Promise<RequestCustomerSummary | null> {
    if (
        typeof customerId !== "string" ||
        customerId.trim().length === 0
    ) {
        return null;
    }

    const trimmedId = customerId.trim();
    const user = await users.findOne(
        buildUserLookupFilter(trimmedId),
        {
            projection: {
                _id: 1,
                id: 1,
                name: 1,
                email: 1,
                phone: 1,
            },
        }
    );

    return user ? toCustomerSummary(user, trimmedId) : null;
}

async function getOperatorCustomerSummary(
    customerId: string
): Promise<OperatorCustomerSummary | null> {
    const customer = await getCustomerSummary(customerId);

    if (!customer) {
        return null;
    }

    return {
        name: customer.name,
        phone: customer.phone,
    };
}

async function getCustomerSummaries(
    customerIds: string[]
): Promise<Map<string, RequestCustomerSummary>> {
    const uniqueIds = Array.from(
        new Set(
            customerIds
                .filter(
                    (id): id is string =>
                        typeof id === "string" &&
                        id.trim().length > 0
                )
                .map((id) => id.trim())
        )
    );
    const summaries = new Map<string, RequestCustomerSummary>();

    if (uniqueIds.length === 0) {
        return summaries;
    }

    const orClauses: Record<string, unknown>[] = [];

    for (const customerId of uniqueIds) {
        orClauses.push({ id: customerId });

        if (OBJECT_ID_PATTERN.test(customerId)) {
            orClauses.push({ _id: new ObjectId(customerId) });
        } else {
            orClauses.push({ _id: customerId });
        }
    }

    const matchedUsers = await users
        .find({ $or: orClauses } as Filter<UserDocument>, {
            projection: {
                _id: 1,
                id: 1,
                name: 1,
                email: 1,
                phone: 1,
            },
        })
        .toArray();

    for (const user of matchedUsers) {
        const summary = toCustomerSummary(user, "");

        if (!summary.id) {
            continue;
        }

        summaries.set(summary.id, summary);

        if (typeof user.id === "string" && user.id.length > 0) {
            summaries.set(user.id, summary);
        }

        if (user._id !== undefined && user._id !== null) {
            summaries.set(String(user._id), summary);
        }
    }

    return summaries;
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

async function getRequestPaymentSummary(
    requestId: ObjectId
): Promise<RequestPaymentSummary | null> {
    const paidTransaction = await transactions.findOne(
        { requestId, status: "PAID" },
        { sort: { verifiedAt: -1, createdAt: -1 } }
    );
    const transaction =
        paidTransaction ??
        (await transactions.findOne(
            { requestId },
            { sort: { createdAt: -1 } }
        ));

    if (!transaction) {
        return null;
    }

    return {
        paymentId: transaction._id.toHexString(),
        provider: transaction.provider,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        status: transaction.status,
        failureReason: transaction.failureReason,
        paymentIntentId: transaction.providerTransactionId,
        verifiedAt: transaction.verifiedAt,
        createdAt: transaction.createdAt,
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
            recyclingCenterId: null,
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

function normalizeListQuery(rawQuery: unknown): RequestListQuery {
    return rawQuery &&
        typeof rawQuery === "object" &&
        !Array.isArray(rawQuery)
        ? (rawQuery as RequestListQuery)
        : {};
}

function getSearchTerm(query: RequestListQuery): string | null {
    const rawSearch = query.search;

    if (rawSearch === undefined || rawSearch === "") {
        return null;
    }

    if (typeof rawSearch !== "string") {
        throw new Error("Invalid search filter");
    }

    const search = rawSearch.trim();

    if (search.length > MAX_SEARCH_LENGTH) {
        throw new Error("Search term is too long");
    }

    return search.length > 0 ? search : null;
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
    query: RequestListQuery,
    customerSearchIds: string[] = []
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

    const search = getSearchTerm(query);

    if (search) {
        const requestNumberCondition: Filter<RequestDocument> = {
            requestNumber: {
                $regex: escapeRegExp(search),
                $options: "i",
            },
        };

        if (customerSearchIds.length > 0) {
            conditions.push({
                $or: [
                    requestNumberCondition,
                    { customerId: { $in: customerSearchIds } },
                ],
            } as Filter<RequestDocument>);
        } else {
            conditions.push(requestNumberCondition);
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
    rawQuery: unknown,
    customerSearchIds: string[] = []
): Promise<RequestListResult> {
    const query = normalizeListQuery(rawQuery);

    const { page, limit } = parsePagination(query);
    const { filter, sortField, sortOrder } = buildListFilter(
        baseFilter,
        query,
        customerSearchIds
    );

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

async function getAdminUserIds(): Promise<string[]> {
    const adminUsers = await users
        .find(
            { role: "admin" } as Filter<UserDocument>,
            { projection: { id: 1, _id: 1 } }
        )
        .toArray();
    const ids = new Set<string>();

    for (const admin of adminUsers) {
        const id =
            typeof admin.id === "string" &&
            admin.id.trim().length > 0
                ? admin.id.trim()
                : admin._id !== undefined && admin._id !== null
                    ? String(admin._id)
                    : "";

        if (id.length > 0) {
            ids.add(id);
        }
    }

    return Array.from(ids);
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

    const adminUserIds = await getAdminUserIds();

    await notificationService.createNotifications(
        adminUserIds.map((userId) => ({
            userId,
            type: "REQUEST_CREATED",
            title: "New collection request",
            message: `New collection request ${request.requestNumber} was submitted.`,
            relatedRequestId: request._id,
        }))
    );

    return request;
}

function toCustomerRequestItem(item: RequestItem): RequestItem {
    const sanitizedItem: RequestItem = { ...item };
    delete sanitizedItem.recyclingCenterId;
    delete sanitizedItem.recyclingCentre;
    return sanitizedItem;
}

export function sanitizeCustomerRequestItems(
    items: RequestItem[]
): RequestItem[] {
    return items.map(toCustomerRequestItem);
}

export async function getMyRequests(
    customerId: string,
    query: unknown
): Promise<RequestListResult> {
    const result = await listRequests({ customerId }, query);

    return {
        ...result,
        items: result.items.map((request) => ({
            ...request,
            items: sanitizeCustomerRequestItems(request.items),
        })),
    };
}

export async function getAllRequests(
    query: unknown
): Promise<AdminRequestListResult> {
    const normalizedQuery = normalizeListQuery(query);
    const searchTerm = getSearchTerm(normalizedQuery);
    const customerSearchIds = searchTerm
        ? await findCustomerIdsByName(searchTerm)
        : [];
    const result = await listRequests(
        {},
        normalizedQuery,
        customerSearchIds
    );
    const customerSummaries = await getCustomerSummaries(
        result.items.map((request) => request.customerId)
    );

    return {
        ...result,
        items: result.items.map((request) => ({
            ...request,
            customer:
                customerSummaries.get(request.customerId) ?? null,
        })),
    };
}

export async function getAssignedRequests(
    operatorId: string,
    query: unknown
): Promise<OperatorAssignedRequestListResult> {
    const result = await listRequests(
        { assignedOperatorId: operatorId },
        query
    );
    const customerSummaries = await getCustomerSummaries(
        result.items.map((request) => request.customerId)
    );

    return {
        ...result,
        items: result.items.map((request) => {
            const customer =
                customerSummaries.get(request.customerId) ?? null;

            return {
                ...request,
                customer: customer
                    ? {
                          name: customer.name,
                          phone: customer.phone,
                      }
                    : null,
            };
        }),
    };
}

export async function getRequestById(
    requestId: string,
    user: AuthenticatedUser
): Promise<RequestDetails | OperatorRequestDetails> {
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

    if (user.role === "admin") {
        const [customer, payment] = await Promise.all([
            getCustomerSummary(request.customerId),
            getRequestPaymentSummary(request._id),
        ]);

        return { ...request, assignedOperator, customer, payment };
    }

    if (user.role === "operator") {
        const customer = await getOperatorCustomerSummary(
            request.customerId
        );

        return { ...request, assignedOperator, customer };
    }

    return {
        ...request,
        assignedOperator,
        items: sanitizeCustomerRequestItems(request.items),
    };
}

export async function getAssignedRequestById(
    requestId: string,
    operatorId: string
): Promise<OperatorAssignedRequestDetails> {
    const objectId = parseRequestId(requestId);
    const request = await requests.findOne({
        _id: objectId,
        assignedOperatorId: operatorId,
    });

    if (!request) {
        throw new Error("Request not found");
    }

    const customer = await getOperatorCustomerSummary(
        request.customerId
    );

    return { ...request, customer };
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
        updates.wasteImageUrl = parseImageUrl(
            body.wasteImageUrl,
            existingRequest.wasteImageUrl
        );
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

        await notificationService.createNotifications([
            {
                userId: updatedRequest.customerId,
                type: "REQUEST_REJECTED",
                title: "Request rejected",
                message: `Your collection request ${updatedRequest.requestNumber} was rejected. Reason: ${rejectionReason}`,
                relatedRequestId: updatedRequest._id,
            },
        ]);

        return updatedRequest;
    }

    const operator = await resolveActiveOperator(
        requireOperatorId(body)
    );
    const updatedRequest = await requests.findOneAndUpdate(
        { _id: objectId, status: existingRequest.status },
        {
            $set: {
                status: "APPROVED",
                rejectionReason: null,
                assignedOperatorId: operator.id,
                updatedAt: new Date(),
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
            type: "REQUEST_APPROVED",
            title: "Request approved",
            message: `Your collection request ${updatedRequest.requestNumber} has been approved and assigned to ${operator.name || "a GreenCycle operator"}.`,
            relatedRequestId: updatedRequest._id,
        },
        {
            userId: operator.id,
            type: "REQUEST_ASSIGNED",
            title: "New request assigned",
            message: `Collection request ${updatedRequest.requestNumber} has been approved and assigned to you.`,
            relatedRequestId: updatedRequest._id,
        },
    ]);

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
    const operator = await resolveActiveOperator(
        requireOperatorId(body)
    );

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

    const currentOperator = await getAssignedOperatorSummary(
        existingRequest.assignedOperatorId
    );

    if (currentOperator?.id === operator.id) {
        throw new Error("Operator is already assigned to this request");
    }

    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: objectId,
            status: existingRequest.status,
            assignedOperatorId: existingRequest.assignedOperatorId,
        },
        {
            $set: {
                assignedOperatorId: operator.id,
                updatedAt: new Date(),
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        throw new Error("Request assignment changed. Please try again.");
    }

    await notificationService.createNotifications([
        {
            userId: updatedRequest.customerId,
            type: "REQUEST_REASSIGNED",
            title: "Request reassigned",
            message: `Your collection request ${updatedRequest.requestNumber} has been reassigned to ${operator.name || "a GreenCycle operator"}.`,
            relatedRequestId: updatedRequest._id,
        },
        {
            userId: operator.id,
            type: "REQUEST_REASSIGNED",
            title: "Request reassigned to you",
            message: `Collection request ${updatedRequest.requestNumber} has been reassigned to you.`,
            relatedRequestId: updatedRequest._id,
        },
    ]);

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

    await notificationService.createNotifications([
        {
            userId: updatedRequest.customerId,
            type: "PICKUP_SCHEDULED",
            title: "Pickup scheduled",
            message: `Pickup for request ${updatedRequest.requestNumber} has been scheduled.`,
            relatedRequestId: updatedRequest._id,
        },
    ]);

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
        ? parseImageUrl(
              body.collectionProofImageUrl,
              existingRequest.collectionProofImageUrl
          )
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

    await notificationService.createNotifications([
        {
            userId: finalizedRequest.customerId,
            type: "WASTE_COLLECTED",
            title: "Waste collected",
            message: `Waste collection for request ${finalizedRequest.requestNumber} has been recorded.`,
            relatedRequestId: finalizedRequest._id,
        },
    ]);

    return finalizedRequest;
}
