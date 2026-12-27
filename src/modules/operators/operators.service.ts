import { ObjectId, type Document, type Filter } from "mongodb";
import { BETTER_AUTH_URL } from "../../config/auth.js";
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
import { notifications } from "../notifications/notifications.model.js";
import {
    requests,
    type PaymentStatus,
    type RequestDocument,
    type RequestStatus,
} from "../requests/requests.model.js";
import { users } from "../users/users.model.js";
import {
    validateImage,
    validateName,
    validatePhone,
} from "../users/users.service.js";
import {
    operators,
    type CreateOperatorInput,
    type OperatorAssignedRequestSummary,
    type OperatorCollectionStats,
    type OperatorDocument,
    type OperatorProfile,
    type UpdateOperatorInput,
    type UpdateOperatorStatusInput,
} from "./operators.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const WEIGHT_PRECISION = 3;
const OPERATOR_ASSIGNMENT_NOTIFICATION_TYPES = [
    "REQUEST_ASSIGNED",
    "REQUEST_REASSIGNED",
] as const;

const BETTER_AUTH_ORIGIN = new URL(BETTER_AUTH_URL).origin;
const BETTER_AUTH_SIGN_UP_URL = `${BETTER_AUTH_URL}/api/auth/sign-up/email`;
const BETTER_AUTH_SIGN_OUT_URL = `${BETTER_AUTH_URL}/api/auth/sign-out`;

const PROTECTED_FIELDS = [
    "role",
    "email",
    "emailVerified",
    "password",
    "id",
    "_id",
    "createdAt",
    "updatedAt",
] as const;

const OPERATOR_PROJECTION = {
    _id: 1,
    id: 1,
    name: 1,
    email: 1,
    phone: 1,
    image: 1,
    role: 1,
    emailVerified: 1,
    isBlocked: 1,
    createdAt: 1,
    updatedAt: 1,
} as const;

const OPERATOR_SORT_FIELD_MAP: Record<string, string> = {
    name: "name",
    email: "email",
    phone: "phone",
    isBlocked: "isBlocked",
    status: "isBlocked",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
};

type OperatorRecord = OperatorDocument & { _id?: unknown };

type ResolvedOperator = {
    record: OperatorRecord;
    profile: OperatorProfile;
    candidateIds: string[];
};

type OperatorCountRow = {
    _id: string;
    total: number;
    completed: number;
    paid: number;
};

type OperatorWeightRow = {
    _id: string;
    collected: number;
    recycled: number;
};

type OperatorStatsFacetRow = {
    totals: {
        totalAssignedRequests: number;
        completedRequests: number;
        paidRequests: number;
    }[];
    weights: {
        totalCollectedWeightKg: number;
        totalRecycledWeightKg: number;
    }[];
};

type OperatorRequestRow = {
    id: string;
    requestNumber: string;
    customerName: string;
    pickupAddress: string;
    status: RequestStatus;
    paymentStatus: PaymentStatus;
    assignedDate: Date | null;
};

type AuthSignUpResult = {
    userId: string;
    cookies: string[];
};

function parseOperatorId(id: string): ObjectId {
    const trimmed = id.trim();

    if (!OBJECT_ID_PATTERN.test(trimmed)) {
        throw new Error("Invalid operator ID");
    }

    return new ObjectId(trimmed);
}

function buildUserIdFilter(userId: string): Filter<OperatorDocument> {
    const trimmed = userId.trim();
    const orClauses: Record<string, unknown>[] = [{ id: trimmed }];

    if (OBJECT_ID_PATTERN.test(trimmed)) {
        orClauses.push({ _id: new ObjectId(trimmed) });
    } else {
        orClauses.push({ _id: trimmed });
    }

    return { $or: orClauses } as Filter<OperatorDocument>;
}

function buildOperatorFilter(userId: string): Filter<OperatorDocument> {
    return {
        $and: [
            buildUserIdFilter(userId),
            { role: "operator" },
        ],
    } as Filter<OperatorDocument>;
}

function toOperatorProfile(user: OperatorRecord): OperatorProfile {
    const id =
        typeof user.id === "string" && user.id.length > 0
            ? user.id
            : user._id !== undefined && user._id !== null
                ? String(user._id)
                : "";

    return {
        id,
        name: typeof user.name === "string" ? user.name : "",
        email: typeof user.email === "string" ? user.email : "",
        phone: typeof user.phone === "string" ? user.phone : "",
        image: typeof user.image === "string" ? user.image : null,
        role: "operator",
        emailVerified: Boolean(user.emailVerified),
        isBlocked: user.isBlocked === true,
        createdAt: user.createdAt instanceof Date ? user.createdAt : null,
        updatedAt: user.updatedAt instanceof Date ? user.updatedAt : null,
    };
}

function roundWeight(value: unknown): number {
    const weight =
        typeof value === "number" && Number.isFinite(value)
            ? value
            : 0;

    if (weight <= 0) {
        return 0;
    }

    return (
        Math.round(
            (weight + Number.EPSILON) * 10 ** WEIGHT_PRECISION
        ) / 10 ** WEIGHT_PRECISION
    );
}

function getOperatorCandidateIds(
    record: OperatorRecord,
    profile: OperatorProfile
): string[] {
    const ids = new Set<string>();

    if (profile.id.trim().length > 0) {
        ids.add(profile.id.trim());
    }

    if (typeof record.id === "string" && record.id.trim().length > 0) {
        ids.add(record.id.trim());
    }

    if (record._id !== undefined && record._id !== null) {
        ids.add(String(record._id));
    }

    return Array.from(ids);
}

async function resolveOperator(
    id: string
): Promise<ResolvedOperator> {
    const objectId = parseOperatorId(id);
    const record = await operators.findOne(
        buildOperatorFilter(objectId.toHexString()),
        { projection: OPERATOR_PROJECTION }
    );

    if (!record) {
        throw new Error("Operator not found");
    }

    const profile = toOperatorProfile(record);

    return {
        record,
        profile,
        candidateIds: getOperatorCandidateIds(record, profile),
    };
}

function buildStatsFromRows(
    candidateIds: string[],
    countByAssignedId: Map<string, OperatorCountRow>,
    weightByAssignedId: Map<string, OperatorWeightRow>
): OperatorCollectionStats {
    let totalAssignedRequests = 0;
    let completedRequests = 0;
    let paidRequests = 0;
    let totalCollectedWeightKg = 0;
    let totalRecycledWeightKg = 0;

    for (const id of candidateIds) {
        const counts = countByAssignedId.get(id);

        if (counts) {
            totalAssignedRequests += counts.total;
            completedRequests += counts.completed;
            paidRequests += counts.paid;
        }

        const weights = weightByAssignedId.get(id);

        if (weights) {
            totalCollectedWeightKg += weights.collected;
            totalRecycledWeightKg += weights.recycled;
        }
    }

    return {
        totalAssignedRequests,
        completedRequests,
        paidRequests,
        totalCollectedWeightKg: roundWeight(totalCollectedWeightKg),
        totalRecycledWeightKg: roundWeight(totalRecycledWeightKg),
    };
}

function validateEmail(value: unknown): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error("Email address is required.");
    }

    const email = value.trim().toLowerCase();

    if (!EMAIL_PATTERN.test(email)) {
        throw new Error("Enter a valid email address.");
    }

    if (email.length > 254) {
        throw new Error("Email address is too long.");
    }

    return email;
}

function validatePassword(value: unknown): string {
    if (typeof value !== "string" || value.length === 0) {
        throw new Error("Password is required.");
    }

    if (value.length < PASSWORD_MIN_LENGTH) {
        throw new Error("Use at least 8 characters.");
    }

    if (value.length > PASSWORD_MAX_LENGTH) {
        throw new Error("Password must be 128 characters or fewer.");
    }

    if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
        throw new Error("Include at least one letter and a number.");
    }

    return value;
}

async function createBetterAuthOperator(data: {
    name: string;
    email: string;
    phone: string;
    password: string;
}): Promise<AuthSignUpResult> {
    let response: Response;

    try {
        response = await fetch(BETTER_AUTH_SIGN_UP_URL, {
            method: "POST",
            headers: {
                "content-type": "application/json",
            },
            body: JSON.stringify(data),
            signal: AbortSignal.timeout(10000),
        });
    } catch (error) {
        console.error("Better Auth sign-up request failed:", error);
        throw new Error("Authentication service is temporarily unavailable.");
    }

    let payload: Record<string, unknown> | null = null;

    try {
        payload = (await response.json()) as Record<string, unknown>;
    } catch {
        payload = null;
    }

    if (!response.ok) {
        const code =
            typeof payload?.code === "string" ? payload.code : "";
        const message =
            typeof payload?.message === "string" ? payload.message : "";

        if (
            code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ||
            code === "USER_ALREADY_EXISTS" ||
            /already exists/i.test(message)
        ) {
            throw new Error("An account with this email already exists");
        }

        if (response.status === 429 || response.status >= 500) {
            console.error(
                "Better Auth sign-up failed with status:",
                response.status
            );
            throw new Error("Authentication service is temporarily unavailable.");
        }

        if (response.status === 400 || response.status === 422) {
            throw new Error("Invalid operator details.");
        }

        throw new Error("Failed to create operator account");
    }

    const authUser = payload?.user as { id?: unknown } | undefined;
    const userId =
        typeof authUser?.id === "string" && authUser.id.length > 0
            ? authUser.id
            : "";

    if (!userId) {
        throw new Error("Failed to create operator account");
    }

    const headers = response.headers as Headers & {
        getSetCookie?: () => string[];
    };
    const cookies =
        typeof headers.getSetCookie === "function"
            ? headers.getSetCookie()
            : [];

    return { userId, cookies };
}

function logPromotionFailure(
    userId: string,
    email: string,
    error?: unknown
): void {
    const reason =
        error instanceof Error ? `${error.name}: ${error.message}` : "User not found";

    console.error(
        "Operator role promotion failed; the Better Auth account remains with its original role.",
        { userId, email, reason }
    );
}

async function signOutCreatedSession(setCookies: string[]): Promise<void> {
    if (setCookies.length === 0) {
        return;
    }

    const cookie = setCookies
        .map((value) => value.split(";")[0]?.trim())
        .filter((value): value is string => Boolean(value))
        .join("; ");

    if (!cookie) {
        return;
    }

    try {
        await fetch(BETTER_AUTH_SIGN_OUT_URL, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                origin: BETTER_AUTH_ORIGIN,
                cookie,
            },
            body: JSON.stringify({}),
            signal: AbortSignal.timeout(5000),
        });
    } catch {
        return;
    }
}

export async function createOperator(
    operatorData: CreateOperatorInput
): Promise<OperatorProfile> {
    if (
        !operatorData ||
        typeof operatorData !== "object" ||
        Array.isArray(operatorData)
    ) {
        throw new Error("Invalid operator details.");
    }

    const body = operatorData as Record<string, unknown>;

    if (Object.prototype.hasOwnProperty.call(body, "role")) {
        throw new Error("Role cannot be supplied by the client.");
    }

    const name = validateName(body.name);
    const email = validateEmail(body.email);
    const phone = validatePhone(body.phone);
    const password = validatePassword(body.password);

    const existingUser = await users.findOne(
        { email },
        {
            collation: { locale: "en", strength: 2 },
            projection: { _id: 1 },
        }
    );

    if (existingUser) {
        throw new Error("An account with this email already exists");
    }

    const authResult = await createBetterAuthOperator({
        name,
        email,
        phone,
        password,
    });

    try {
        let updatedUser;

        try {
            updatedUser = await operators.findOneAndUpdate(
                {
                    $and: [
                        buildUserIdFilter(authResult.userId),
                        { email },
                    ],
                } as Filter<OperatorDocument>,
                {
                    $set: {
                        role: "operator",
                        updatedAt: new Date(),
                    },
                },
                {
                    returnDocument: "after",
                    projection: OPERATOR_PROJECTION,
                }
            );
        } catch (error) {
            logPromotionFailure(authResult.userId, email, error);
            throw new Error("Failed to create operator account");
        }

        if (!updatedUser) {
            logPromotionFailure(authResult.userId, email);
            throw new Error("Failed to create operator account");
        }

        return toOperatorProfile(updatedUser);
    } finally {
        await signOutCreatedSession(authResult.cookies);
    }
}

export async function getAllOperators(
    rawQuery: unknown = {}
): Promise<PaginatedResult<OperatorProfile>> {
    const query = normalizeListQuery(rawQuery);
    const { page, limit } = parsePagination(query);
    const search = getSearchTerm(query);
    const status = parseActiveStatusFilter(
        query,
        "Invalid operator status filter"
    );
    const { sortField, sortOrder } = parseSort(
        query,
        OPERATOR_SORT_FIELD_MAP,
        "createdAt",
        -1
    );
    const conditions: Filter<OperatorDocument>[] = [{ role: "operator" }];

    if (status === "active") {
        conditions.push({ isBlocked: { $ne: true } });
    } else if (status === "inactive") {
        conditions.push({ isBlocked: true });
    }

    if (search) {
        conditions.push(
            buildSearchOrFilter<OperatorDocument>(search, [
                "name",
                "email",
                "phone",
            ])
        );
    }

    const filter = combineFilters(conditions);
    const [operatorList, totalItems] = await Promise.all([
        operators
            .find(filter, { projection: OPERATOR_PROJECTION })
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        operators.countDocuments(filter),
    ]);

    const [countRows, weightRows] = await Promise.all([
        requests
            .aggregate<OperatorCountRow>([
                {
                    $match: {
                        assignedOperatorId: { $type: "string" },
                    },
                },
                {
                    $group: {
                        _id: "$assignedOperatorId",
                        total: { $sum: 1 },
                        completed: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$status", "COMPLETED"] },
                                    1,
                                    0,
                                ],
                            },
                        },
                        paid: {
                            $sum: {
                                $cond: [
                                    {
                                        $eq: [
                                            "$paymentStatus",
                                            "PAID",
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },
                    },
                },
            ])
            .toArray(),
        requests
            .aggregate<OperatorWeightRow>([
                {
                    $match: {
                        assignedOperatorId: { $type: "string" },
                    },
                },
                { $unwind: "$items" },
                {
                    $group: {
                        _id: "$assignedOperatorId",
                        collected: {
                            $sum: {
                                $cond: [
                                    {
                                        $and: [
                                            {
                                                $isNumber:
                                                    "$items.actualWeightKg",
                                            },
                                            {
                                                $gte: [
                                                    "$items.actualWeightKg",
                                                    0,
                                                ],
                                            },
                                        ],
                                    },
                                    {
                                        $convert: {
                                            input:
                                                "$items.actualWeightKg",
                                            to: "double",
                                            onError: 0,
                                            onNull: 0,
                                        },
                                    },
                                    0,
                                ],
                            },
                        },
                        recycled: {
                            $sum: {
                                $cond: [
                                    {
                                        $and: [
                                            {
                                                $isNumber:
                                                    "$items.recyclableWeightKg",
                                            },
                                            {
                                                $gte: [
                                                    "$items.recyclableWeightKg",
                                                    0,
                                                ],
                                            },
                                        ],
                                    },
                                    {
                                        $convert: {
                                            input:
                                                "$items.recyclableWeightKg",
                                            to: "double",
                                            onError: 0,
                                            onNull: 0,
                                        },
                                    },
                                    0,
                                ],
                            },
                        },
                    },
                },
            ])
            .toArray(),
    ]);

    const countByAssignedId = new Map(
        countRows.map((row) => [row._id, row])
    );
    const weightByAssignedId = new Map(
        weightRows.map((row) => [row._id, row])
    );

    const items = operatorList.map((record) => {
        const profile = toOperatorProfile(record);
        const stats = buildStatsFromRows(
            getOperatorCandidateIds(record, profile),
            countByAssignedId,
            weightByAssignedId
        );

        return {
            ...profile,
            assignedRequestCount: stats.totalAssignedRequests,
            stats,
        };
    });

    return buildPaginationResult(items, page, limit, totalItems);
}

export async function getOperatorStats(
    id: string
): Promise<OperatorCollectionStats> {
    const { candidateIds } = await resolveOperator(id);

    const rows = await requests
        .aggregate<OperatorStatsFacetRow>([
            {
                $match: {
                    assignedOperatorId: { $in: candidateIds },
                },
            },
            {
                $facet: {
                    totals: [
                        {
                            $group: {
                                _id: null,
                                totalAssignedRequests: { $sum: 1 },
                                completedRequests: {
                                    $sum: {
                                        $cond: [
                                            {
                                                $eq: [
                                                    "$status",
                                                    "COMPLETED",
                                                ],
                                            },
                                            1,
                                            0,
                                        ],
                                    },
                                },
                                paidRequests: {
                                    $sum: {
                                        $cond: [
                                            {
                                                $eq: [
                                                    "$paymentStatus",
                                                    "PAID",
                                                ],
                                            },
                                            1,
                                            0,
                                        ],
                                    },
                                },
                            },
                        },
                    ],
                    weights: [
                        { $unwind: "$items" },
                        {
                            $group: {
                                _id: null,
                                totalCollectedWeightKg: {
                                    $sum: {
                                        $cond: [
                                            {
                                                $and: [
                                                    {
                                                        $isNumber:
                                                            "$items.actualWeightKg",
                                                    },
                                                    {
                                                        $gte: [
                                                            "$items.actualWeightKg",
                                                            0,
                                                        ],
                                                    },
                                                ],
                                            },
                                            {
                                                $convert: {
                                                    input:
                                                        "$items.actualWeightKg",
                                                    to: "double",
                                                    onError: 0,
                                                    onNull: 0,
                                                },
                                            },
                                            0,
                                        ],
                                    },
                                },
                                totalRecycledWeightKg: {
                                    $sum: {
                                        $cond: [
                                            {
                                                $and: [
                                                    {
                                                        $isNumber:
                                                            "$items.recyclableWeightKg",
                                                    },
                                                    {
                                                        $gte: [
                                                            "$items.recyclableWeightKg",
                                                            0,
                                                        ],
                                                    },
                                                ],
                                            },
                                            {
                                                $convert: {
                                                    input:
                                                        "$items.recyclableWeightKg",
                                                    to: "double",
                                                    onError: 0,
                                                    onNull: 0,
                                                },
                                            },
                                            0,
                                        ],
                                    },
                                },
                            },
                        },
                    ],
                },
            },
        ])
        .toArray();

    const facet = rows[0];
    const totals = facet?.totals?.[0];
    const weights = facet?.weights?.[0];

    return {
        totalAssignedRequests: totals?.totalAssignedRequests ?? 0,
        completedRequests: totals?.completedRequests ?? 0,
        paidRequests: totals?.paidRequests ?? 0,
        totalCollectedWeightKg: roundWeight(
            weights?.totalCollectedWeightKg
        ),
        totalRecycledWeightKg: roundWeight(
            weights?.totalRecycledWeightKg
        ),
    };
}

export async function getOperatorAssignedRequests(
    id: string
): Promise<OperatorAssignedRequestSummary[]> {
    const { candidateIds } = await resolveOperator(id);

    const pipeline: Document[] = [
        {
            $match: {
                assignedOperatorId: { $in: candidateIds },
            },
        },
        { $sort: { createdAt: -1 } },
        {
            $lookup: {
                from: "user",
                let: { customerId: "$customerId" },
                pipeline: [
                    {
                        $match: {
                            $expr: {
                                $or: [
                                    {
                                        $eq: [
                                            "$id",
                                            "$$customerId",
                                        ],
                                    },
                                    {
                                        $eq: [
                                            { $toString: "$_id" },
                                            "$$customerId",
                                        ],
                                    },
                                ],
                            },
                        },
                    },
                    { $project: { name: 1 } },
                    { $limit: 1 },
                ],
                as: "customerDocs",
            },
        },
        {
            $lookup: {
                from: "notifications",
                let: {
                    requestId: "$_id",
                    operatorId: "$assignedOperatorId",
                },
                pipeline: [
                    {
                        $match: {
                            $expr: {
                                $and: [
                                    {
                                        $eq: [
                                            "$relatedRequestId",
                                            "$$requestId",
                                        ],
                                    },
                                    {
                                        $eq: [
                                            "$userId",
                                            "$$operatorId",
                                        ],
                                    },
                                    {
                                        $in: [
                                            "$type",
                                            [
                                                "REQUEST_ASSIGNED",
                                                "REQUEST_REASSIGNED",
                                            ],
                                        ],
                                    },
                                ],
                            },
                        },
                    },
                    { $sort: { createdAt: -1 } },
                    { $limit: 1 },
                    { $project: { createdAt: 1 } },
                ],
                as: "assignmentNotifications",
            },
        },
        {
            $project: {
                _id: 0,
                id: { $toString: "$_id" },
                requestNumber: {
                    $ifNull: ["$requestNumber", ""],
                },
                customerName: {
                    $ifNull: [
                        {
                            $arrayElemAt: [
                                "$customerDocs.name",
                                0,
                            ],
                        },
                        "",
                    ],
                },
                pickupAddress: {
                    $ifNull: ["$pickup.address", ""],
                },
                status: "$status",
                paymentStatus: "$paymentStatus",
                assignedDate: {
                    $ifNull: [
                        {
                            $arrayElemAt: [
                                "$assignmentNotifications.createdAt",
                                0,
                            ],
                        },
                        { $ifNull: ["$updatedAt", "$createdAt"] },
                    ],
                },
            },
        },
    ];

    return requests
        .aggregate<OperatorRequestRow>(pipeline)
        .toArray();
}

export async function getOperatorById(id: string): Promise<OperatorProfile> {
    const objectId = parseOperatorId(id);
    const operator = await operators.findOne(
        buildOperatorFilter(objectId.toHexString()),
        { projection: OPERATOR_PROJECTION }
    );

    if (!operator) {
        throw new Error("Operator not found");
    }

    return toOperatorProfile(operator);
}

export async function updateOperator(
    id: string,
    updateData: UpdateOperatorInput
): Promise<OperatorProfile> {
    const objectId = parseOperatorId(id);

    if (
        !updateData ||
        typeof updateData !== "object" ||
        Array.isArray(updateData)
    ) {
        throw new Error("No valid fields provided for update");
    }

    const body = updateData as Record<string, unknown>;

    for (const field of PROTECTED_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            throw new Error("Protected account fields cannot be updated");
        }
    }

    const updates: Record<string, unknown> = {};

    if (body.name !== undefined) {
        updates.name = validateName(body.name);
    }

    if (body.phone !== undefined) {
        updates.phone = validatePhone(body.phone);
    }

    if (body.image !== undefined) {
        const existingOperator = await operators.findOne(
            buildOperatorFilter(objectId.toHexString()),
            { projection: { image: 1 } }
        );

        if (!existingOperator) {
            throw new Error("Operator not found");
        }

        const existingImage =
            typeof existingOperator.image === "string"
                ? existingOperator.image
                : null;

        updates.image = validateImage(body.image, existingImage);
    }

    if (body.isBlocked !== undefined) {
        if (typeof body.isBlocked !== "boolean") {
            throw new Error("isBlocked must be a boolean");
        }

        updates.isBlocked = body.isBlocked;
    }

    if (Object.keys(updates).length === 0) {
        throw new Error("No valid fields provided for update");
    }

    updates.updatedAt = new Date();

    const updatedOperator = await operators.findOneAndUpdate(
        buildOperatorFilter(objectId.toHexString()),
        { $set: updates },
        {
            returnDocument: "after",
            projection: OPERATOR_PROJECTION,
        }
    );

    if (!updatedOperator) {
        throw new Error("Operator not found");
    }

    return toOperatorProfile(updatedOperator);
}

export async function updateOperatorStatus(
    id: string,
    statusData: UpdateOperatorStatusInput
): Promise<OperatorProfile> {
    parseOperatorId(id);

    if (!statusData || typeof statusData.isBlocked !== "boolean") {
        throw new Error("isBlocked must be a boolean");
    }

    return updateOperator(id, { isBlocked: statusData.isBlocked });
}

export async function deleteOperator(id: string): Promise<{ id: string }> {
    const resolved = await resolveOperator(id);
    const [assignedCount, assignmentHistoryCount] = await Promise.all([
        requests.countDocuments({
            assignedOperatorId: { $in: resolved.candidateIds },
        } as Filter<RequestDocument>),
        notifications.countDocuments({
            userId: { $in: resolved.candidateIds },
            type: {
                $in: [...OPERATOR_ASSIGNMENT_NOTIFICATION_TYPES],
            },
        }),
    ]);

    if (assignedCount > 0 || assignmentHistoryCount > 0) {
        throw new Error(
            "Operator has existing collection records and cannot be deleted. Deactivate the operator instead."
        );
    }

    const deleteFilter = buildOperatorFilter(
        resolved.profile.id ||
            parseOperatorId(id).toHexString()
    );
    const result = await operators.deleteOne(deleteFilter);

    if (result.deletedCount === 0) {
        throw new Error("Operator not found");
    }

    const authUserIds = Array.from(
        new Set(resolved.candidateIds)
    );

    if (authUserIds.length > 0) {
        await Promise.all([
            db.collection("session").deleteMany({
                userId: { $in: authUserIds },
            }),
            db.collection("account").deleteMany({
                userId: { $in: authUserIds },
            }),
        ]);
    }

    return { id: resolved.profile.id };
}
