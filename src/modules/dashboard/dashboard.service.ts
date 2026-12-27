import type { Document } from "mongodb";
import { transactions } from "../payments/payments.model.js";
import {
    REQUEST_STATUSES,
    requests,
    type RequestStatus,
} from "../requests/requests.model.js";
import { users } from "../users/users.model.js";
import type {
    AdminDashboardData,
    AreaCollectionStatisticsPoint,
    CollectionRequestStatusDistributionPoint,
    OperatorDashboardData,
    OperatorDashboardSummary,
    RecyclingCentrePerformancePoint,
    WasteCategoryDistributionPoint,
} from "./dashboard.model.js";

const WEIGHT_PRECISION = 3;

const OPERATOR_COLLECTION_STATISTICS_STATUSES: readonly RequestStatus[] = [
    "APPROVED",
    "SCHEDULED",
    "COLLECTED",
    "AWAITING_PAYMENT",
    "PAID",
    "COMPLETED",
];

const VERIFIED_PAID_TRANSACTION_MATCH = {
    status: "PAID",
    verifiedAt: { $type: "date" },
    amountMinor: { $type: "number", $gt: 0 },
    currency: "BDT",
    provider: "stripe",
    requestId: { $type: "objectId" },
} as const;

type CountBucket = {
    count: number;
};

type UserFacetRow = {
    customers: CountBucket[];
    operators: CountBucket[];
};

type StatusCountBucket = {
    _id: string | null;
    count: number;
};

type MonthlyRequestBucket = {
    _id: string;
    count: number;
};

type WasteTotalBucket = {
    totalWeightKg: number;
};

type WasteCategoryBucket = {
    categoryId: string;
    categoryName: string | null;
    weightKg: number;
};

type RecyclingTotalsBucket = {
    recycledWeightKg: number;
    nonRecycledWeightKg: number;
};

type AreaCollectionBucket = {
    areaId: string;
    areaName: string | null;
    totalRequests: number;
    totalCollectedWeightKg: number;
};

type RecyclingCentrePerformanceBucket = {
    recyclingCentre: string;
    processedWeightKg: number;
    processedRequests: number;
};

type RequestFacetRow = {
    statusCounts: StatusCountBucket[];
    monthlyRequests: MonthlyRequestBucket[];
    wasteTotals: WasteTotalBucket[];
    wasteByCategory: WasteCategoryBucket[];
    recyclingTotals: RecyclingTotalsBucket[];
    areaCollectionStatistics: AreaCollectionBucket[];
    recyclingCentrePerformance: RecyclingCentrePerformanceBucket[];
};

type OperatorFacetRow = {
    statusCounts: StatusCountBucket[];
    wasteTotals: WasteTotalBucket[];
    wasteByCategory: WasteCategoryBucket[];
};

type RevenueTotalBucket = {
    totalAmountMinor: number;
};

type MonthlyRevenueBucket = {
    _id: string;
    amountMinor: number;
};

type RevenueFacetRow = {
    totals: RevenueTotalBucket[];
    monthly: MonthlyRevenueBucket[];
};

function toFiniteNumber(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value)
        ? value
        : 0;
}

function readCount(rows: CountBucket[] | undefined): number {
    const count = rows?.[0]?.count;

    if (typeof count !== "number" || !Number.isFinite(count)) {
        return 0;
    }

    return Math.max(0, Math.trunc(count));
}

function roundWeight(value: unknown): number {
    const weight = toFiniteNumber(value);

    if (weight <= 0) {
        return 0;
    }

    return (
        Math.round(
            (weight + Number.EPSILON) * 10 ** WEIGHT_PRECISION
        ) / 10 ** WEIGHT_PRECISION
    );
}

function roundMoneyFromMinor(value: unknown): number {
    const amountMinor = toFiniteNumber(value);

    if (amountMinor <= 0) {
        return 0;
    }

    return Math.round(amountMinor) / 100;
}

function normalizeMonth(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0
        ? value.trim()
        : null;
}

function buildStatusDistribution(
    statusCounts: Map<string, number>,
    statuses: readonly RequestStatus[] = REQUEST_STATUSES
): CollectionRequestStatusDistributionPoint[] {
    return statuses.map((status) => ({
        status,
        count: statusCounts.get(status) ?? 0,
    }));
}

function buildUserFacetPipeline(): Document[] {
    return [
        {
            $facet: {
                customers: [
                    { $match: { role: "customer" } },
                    { $count: "count" },
                ],
                operators: [
                    { $match: { role: "operator" } },
                    { $count: "count" },
                ],
            },
        },
    ];
}

function buildStatusCountsStage(): Document[] {
    return [
        {
            $group: {
                _id: { $ifNull: ["$status", "UNKNOWN"] },
                count: { $sum: 1 },
            },
        },
    ];
}

function buildWasteTotalsStage(): Document[] {
    return [
        { $unwind: "$items" },
        {
            $match: {
                "items.actualWeightKg": {
                    $type: "number",
                    $gte: 0,
                },
            },
        },
        {
            $group: {
                _id: null,
                totalWeightKg: {
                    $sum: "$items.actualWeightKg",
                },
            },
        },
    ];
}

function buildWasteCategoryStage(): Document[] {
    return [
        { $unwind: "$items" },
        {
            $match: {
                "items.categoryId": {
                    $type: "objectId",
                },
                "items.actualWeightKg": {
                    $type: "number",
                    $gte: 0,
                },
            },
        },
        {
            $group: {
                _id: "$items.categoryId",
                categoryNameSnapshot: {
                    $first: "$items.categoryNameSnapshot",
                },
                weightKg: {
                    $sum: "$items.actualWeightKg",
                },
            },
        },
        {
            $lookup: {
                from: "categories",
                localField: "_id",
                foreignField: "_id",
                as: "category",
            },
        },
        {
            $project: {
                _id: 0,
                categoryId: { $toString: "$_id" },
                categoryName: {
                    $ifNull: [
                        {
                            $arrayElemAt: ["$category.name", 0],
                        },
                        {
                            $ifNull: [
                                "$categoryNameSnapshot",
                                "Uncategorized",
                            ],
                        },
                    ],
                },
                weightKg: {
                    $round: ["$weightKg", WEIGHT_PRECISION],
                },
            },
        },
        { $sort: { weightKg: -1, categoryName: 1 } },
    ];
}

function buildWasteCategoryDistribution(
    buckets: WasteCategoryBucket[] | undefined
): WasteCategoryDistributionPoint[] {
    return (buckets ?? [])
        .map((bucket) => ({
            categoryId:
                typeof bucket.categoryId === "string"
                    ? bucket.categoryId
                    : "",
            categoryName:
                typeof bucket.categoryName === "string" &&
                bucket.categoryName.trim().length > 0
                    ? bucket.categoryName.trim()
                    : "Uncategorized",
            weightKg: roundWeight(bucket.weightKg),
        }))
        .filter(
            (bucket) =>
                bucket.categoryId.length > 0 &&
                bucket.weightKg > 0
        )
        .sort(
            (left, right) =>
                right.weightKg - left.weightKg ||
                left.categoryName.localeCompare(right.categoryName)
        );
}

function buildAreaCollectionStatisticsStage(): Document[] {
    return [
        {
            $match: {
                "pickup.areaId": { $type: "objectId" },
            },
        },
        {
            $group: {
                _id: "$pickup.areaId",
                areaNameSnapshot: {
                    $first: "$pickup.areaNameSnapshot",
                },
                totalRequests: { $sum: 1 },
                totalCollectedWeightKg: {
                    $sum: {
                        $reduce: {
                            input: { $ifNull: ["$items", []] },
                            initialValue: 0,
                            in: {
                                $add: [
                                    "$$value",
                                    {
                                        $cond: [
                                            {
                                                $and: [
                                                    {
                                                        $isNumber:
                                                            "$$this.actualWeightKg",
                                                    },
                                                    {
                                                        $gte: [
                                                            "$$this.actualWeightKg",
                                                            0,
                                                        ],
                                                    },
                                                ],
                                            },
                                            {
                                                $convert: {
                                                    input:
                                                        "$$this.actualWeightKg",
                                                    to: "double",
                                                    onError: 0,
                                                    onNull: 0,
                                                },
                                            },
                                            0,
                                        ],
                                    },
                                ],
                            },
                        },
                    },
                },
            },
        },
        {
            $lookup: {
                from: "areas",
                localField: "_id",
                foreignField: "_id",
                as: "area",
            },
        },
        {
            $project: {
                _id: 0,
                areaId: { $toString: "$_id" },
                areaName: {
                    $ifNull: [
                        { $arrayElemAt: ["$area.name", 0] },
                        {
                            $ifNull: [
                                "$areaNameSnapshot",
                                "Unknown Area",
                            ],
                        },
                    ],
                },
                totalRequests: 1,
                totalCollectedWeightKg: {
                    $round: [
                        "$totalCollectedWeightKg",
                        WEIGHT_PRECISION,
                    ],
                },
            },
        },
        {
            $sort: {
                totalCollectedWeightKg: -1,
                areaName: 1,
            },
        },
    ];
}

function buildRecyclingCentrePerformanceStage(): Document[] {
    return [
        {
            $match: {
                "items.processingStatus": "PROCESSED",
            },
        },
        { $unwind: "$items" },
        {
            $match: {
                "items.processingStatus": "PROCESSED",
                "items.recyclableWeightKg": {
                    $type: "number",
                    $gte: 0,
                },
                "items.nonRecyclableWeightKg": {
                    $type: "number",
                    $gte: 0,
                },
            },
        },
        {
            $addFields: {
                itemCenterId: {
                    $cond: [
                        {
                            $eq: [
                                {
                                    $type: "$items.recyclingCenterId",
                                },
                                "objectId",
                            ],
                        },
                        "$items.recyclingCenterId",
                        null,
                    ],
                },
                itemCentreSnapshot: {
                    $cond: [
                        {
                            $eq: [
                                {
                                    $type: "$items.recyclingCentre",
                                },
                                "string",
                            ],
                        },
                        {
                            $let: {
                                vars: {
                                    trimmedCentre: {
                                        $trim: {
                                            input:
                                                "$items.recyclingCentre",
                                        },
                                    },
                                },
                                in: {
                                    $cond: [
                                        {
                                            $eq: [
                                                "$$trimmedCentre",
                                                "",
                                            ],
                                        },
                                        null,
                                        "$$trimmedCentre",
                                    ],
                                },
                            },
                        },
                        null,
                    ],
                },
            },
        },
        {
            $match: {
                $or: [
                    { itemCenterId: { $ne: null } },
                    {
                        itemCentreSnapshot: {
                            $type: "string",
                        },
                    },
                ],
            },
        },
        {
            $group: {
                _id: {
                    $cond: [
                        { $ne: ["$itemCenterId", null] },
                        {
                            centerId: "$itemCenterId",
                            legacyName: null,
                        },
                        {
                            centerId: null,
                            legacyName: "$itemCentreSnapshot",
                        },
                    ],
                },
                snapshotName: {
                    $max: "$itemCentreSnapshot",
                },
                processedWeightKg: {
                    $sum: {
                        $add: [
                            {
                                $convert: {
                                    input:
                                        "$items.recyclableWeightKg",
                                    to: "double",
                                    onError: 0,
                                    onNull: 0,
                                },
                            },
                            {
                                $convert: {
                                    input:
                                        "$items.nonRecyclableWeightKg",
                                    to: "double",
                                    onError: 0,
                                    onNull: 0,
                                },
                            },
                        ],
                    },
                },
                requestIds: { $addToSet: "$_id" },
            },
        },
        {
            $lookup: {
                from: "recyclingCenters",
                localField: "_id.centerId",
                foreignField: "_id",
                as: "center",
            },
        },
        {
            $addFields: {
                resolvedCenterName: {
                    $let: {
                        vars: {
                            center: {
                                $arrayElemAt: ["$center", 0],
                            },
                        },
                        in: {
                            $cond: [
                                { $ne: ["$_id.centerId", null] },
                                {
                                    $let: {
                                        vars: {
                                            rawName: {
                                                $ifNull: [
                                                    "$$center.name",
                                                    "",
                                                ],
                                            },
                                        },
                                        in: {
                                            $cond: [
                                                {
                                                    $eq: [
                                                        {
                                                            $type: "$$rawName",
                                                        },
                                                        "string",
                                                    ],
                                                },
                                                {
                                                    $let: {
                                                        vars: {
                                                            trimmedName: {
                                                                $trim: {
                                                                    input: "$$rawName",
                                                                },
                                                            },
                                                        },
                                                        in: {
                                                            $cond: [
                                                                {
                                                                    $ne: [
                                                                        "$$trimmedName",
                                                                        "",
                                                                    ],
                                                                },
                                                                "$$trimmedName",
                                                                {
                                                                    $ifNull:
                                                                        [
                                                                            "$snapshotName",
                                                                            "Unknown Recycling Centre",
                                                                        ],
                                                                },
                                                            ],
                                                        },
                                                    },
                                                },
                                                {
                                                    $ifNull: [
                                                        "$snapshotName",
                                                        "Unknown Recycling Centre",
                                                    ],
                                                },
                                            ],
                                        },
                                    },
                                },
                                {
                                    $ifNull: [
                                        "$_id.legacyName",
                                        "$snapshotName",
                                    ],
                                },
                            ],
                        },
                    },
                },
            },
        },
        {
            $match: {
                resolvedCenterName: {
                    $type: "string",
                    $ne: "",
                },
            },
        },
        {
            $project: {
                _id: 0,
                recyclingCentre: "$resolvedCenterName",
                processedWeightKg: {
                    $round: ["$processedWeightKg", WEIGHT_PRECISION],
                },
                processedRequests: { $size: "$requestIds" },
            },
        },
        {
            $sort: {
                processedWeightKg: -1,
                recyclingCentre: 1,
            },
        },
    ];
}

function buildAreaCollectionStatistics(
    buckets: AreaCollectionBucket[] | undefined
): AreaCollectionStatisticsPoint[] {
    return (buckets ?? [])
        .map((bucket) => ({
            areaId:
                typeof bucket.areaId === "string"
                    ? bucket.areaId
                    : "",
            areaName:
                typeof bucket.areaName === "string" &&
                bucket.areaName.trim().length > 0
                    ? bucket.areaName.trim()
                    : "Unknown Area",
            totalRequests: Math.max(
                0,
                Math.trunc(toFiniteNumber(bucket.totalRequests))
            ),
            totalCollectedWeightKg: roundWeight(
                bucket.totalCollectedWeightKg
            ),
        }))
        .filter((bucket) => bucket.areaId.length > 0)
        .sort(
            (left, right) =>
                right.totalCollectedWeightKg -
                    left.totalCollectedWeightKg ||
                left.areaName.localeCompare(right.areaName)
        );
}

function buildRecyclingCentrePerformance(
    buckets: RecyclingCentrePerformanceBucket[] | undefined
): RecyclingCentrePerformancePoint[] {
    return (buckets ?? [])
        .map((bucket) => ({
            recyclingCentre:
                typeof bucket.recyclingCentre === "string"
                    ? bucket.recyclingCentre.trim()
                    : "",
            processedWeightKg: roundWeight(
                bucket.processedWeightKg
            ),
            processedRequests: Math.max(
                0,
                Math.trunc(toFiniteNumber(bucket.processedRequests))
            ),
        }))
        .filter(
            (bucket) =>
                bucket.recyclingCentre.length > 0 &&
                bucket.processedWeightKg > 0
        )
        .sort(
            (left, right) =>
                right.processedWeightKg -
                    left.processedWeightKg ||
                left.recyclingCentre.localeCompare(
                    right.recyclingCentre
                )
        );
}

function buildRequestFacetPipeline(): Document[] {
    return [
        {
            $facet: {
                statusCounts: buildStatusCountsStage(),
                monthlyRequests: [
                    {
                        $match: {
                            createdAt: { $type: "date" },
                        },
                    },
                    {
                        $group: {
                            _id: {
                                $dateToString: {
                                    format: "%Y-%m",
                                    date: "$createdAt",
                                    timezone: "UTC",
                                },
                            },
                            count: { $sum: 1 },
                        },
                    },
                    { $sort: { _id: 1 } },
                ],
                wasteTotals: buildWasteTotalsStage(),
                wasteByCategory: buildWasteCategoryStage(),
                recyclingTotals: [
                    { $unwind: "$items" },
                    {
                        $match: {
                            "items.processingStatus": "PROCESSED",
                            "items.recyclableWeightKg": {
                                $type: "number",
                                $gte: 0,
                            },
                            "items.nonRecyclableWeightKg": {
                                $type: "number",
                                $gte: 0,
                            },
                        },
                    },
                    {
                        $group: {
                            _id: null,
                            recycledWeightKg: {
                                $sum: "$items.recyclableWeightKg",
                            },
                            nonRecycledWeightKg: {
                                $sum: "$items.nonRecyclableWeightKg",
                            },
                        },
                    },
                ],
                areaCollectionStatistics:
                    buildAreaCollectionStatisticsStage(),
                recyclingCentrePerformance:
                    buildRecyclingCentrePerformanceStage(),
            },
        },
    ];
}

function buildOperatorFacetPipeline(
    operatorId: string
): Document[] {
    return [
        { $match: { assignedOperatorId: operatorId } },
        {
            $facet: {
                statusCounts: buildStatusCountsStage(),
                wasteTotals: buildWasteTotalsStage(),
                wasteByCategory: buildWasteCategoryStage(),
            },
        },
    ];
}

function buildRevenueFacetPipeline(): Document[] {
    return [
        { $match: VERIFIED_PAID_TRANSACTION_MATCH },
        { $sort: { verifiedAt: 1, _id: 1 } },
        {
            $group: {
                _id: "$requestId",
                amountMinor: { $first: "$amountMinor" },
                verifiedAt: { $first: "$verifiedAt" },
            },
        },
        {
            $facet: {
                totals: [
                    {
                        $group: {
                            _id: null,
                            totalAmountMinor: {
                                $sum: "$amountMinor",
                            },
                        },
                    },
                ],
                monthly: [
                    {
                        $group: {
                            _id: {
                                $dateToString: {
                                    format: "%Y-%m",
                                    date: "$verifiedAt",
                                    timezone: "UTC",
                                },
                            },
                            amountMinor: {
                                $sum: "$amountMinor",
                            },
                        },
                    },
                    { $sort: { _id: 1 } },
                ],
            },
        },
    ];
}

export async function getAdminDashboard(): Promise<AdminDashboardData> {
    const [userFacets, requestFacets, revenueFacets] =
        await Promise.all([
            users.aggregate<UserFacetRow>(buildUserFacetPipeline()).toArray(),
            requests
                .aggregate<RequestFacetRow>(buildRequestFacetPipeline())
                .toArray(),
            transactions
                .aggregate<RevenueFacetRow>(buildRevenueFacetPipeline())
                .toArray(),
        ]);

    const userFacet = userFacets[0];
    const requestFacet = requestFacets[0];
    const revenueFacet = revenueFacets[0];

    const totalCustomers = readCount(userFacet?.customers);
    const totalOperators = readCount(userFacet?.operators);

    let totalCollectionRequests = 0;
    const statusCounts = new Map<string, number>();

    for (const bucket of requestFacet?.statusCounts ?? []) {
        const count = Math.max(
            0,
            Math.trunc(toFiniteNumber(bucket.count))
        );
        totalCollectionRequests += count;

        if (typeof bucket._id === "string") {
            statusCounts.set(
                bucket._id,
                (statusCounts.get(bucket._id) ?? 0) + count
            );
        }
    }

    const pendingRequests = statusCounts.get("REQUESTED") ?? 0;
    const scheduledPickups = statusCounts.get("SCHEDULED") ?? 0;
    const completedRequests = statusCounts.get("COMPLETED") ?? 0;

    const monthlyCollectionRequests = (
        requestFacet?.monthlyRequests ?? []
    )
        .flatMap((bucket) => {
            const month = normalizeMonth(bucket._id);

            return month
                ? [
                      {
                          month,
                          count: Math.max(
                              0,
                              Math.trunc(toFiniteNumber(bucket.count))
                          ),
                      },
                  ]
                : [];
        })
        .sort((left, right) => left.month.localeCompare(right.month));

    const totalWasteCollectedKg = roundWeight(
        requestFacet?.wasteTotals?.[0]?.totalWeightKg
    );

    const wasteCategoryDistribution = buildWasteCategoryDistribution(
        requestFacet?.wasteByCategory
    );

    const areaCollectionStatistics = buildAreaCollectionStatistics(
        requestFacet?.areaCollectionStatistics
    );

    const recyclingCentrePerformance =
        buildRecyclingCentrePerformance(
            requestFacet?.recyclingCentrePerformance
        );

    const recyclingTotals = requestFacet?.recyclingTotals?.[0];
    const totalRecycledWasteKg = roundWeight(
        recyclingTotals?.recycledWeightKg
    );
    const totalNonRecycledWasteKg = roundWeight(
        recyclingTotals?.nonRecycledWeightKg
    );

    const totalRevenue = roundMoneyFromMinor(
        revenueFacet?.totals?.[0]?.totalAmountMinor
    );

    const monthlyRevenue = (revenueFacet?.monthly ?? [])
        .flatMap((bucket) => {
            const month = normalizeMonth(bucket._id);

            return month
                ? [
                      {
                          month,
                          revenue: roundMoneyFromMinor(
                              bucket.amountMinor
                          ),
                      },
                  ]
                : [];
        })
        .sort((left, right) => left.month.localeCompare(right.month));

    return {
        summary: {
            totalCustomers,
            totalOperators,
            totalCollectionRequests,
            pendingRequests,
            scheduledPickups,
            completedRequests,
            totalWasteCollectedKg,
            totalRecycledWasteKg,
            totalRevenue,
        },
        charts: {
            monthlyCollectionRequests,
            monthlyRevenue,
            wasteCategoryDistribution,
            recycledVsNonRecycledWaste: [
                {
                    key: "recycled",
                    label: "Recycled",
                    weightKg: totalRecycledWasteKg,
                },
                {
                    key: "nonRecycled",
                    label: "Non-Recycled",
                    weightKg: totalNonRecycledWasteKg,
                },
            ],
            collectionRequestStatusDistribution:
                buildStatusDistribution(statusCounts),
            areaCollectionStatistics,
            recyclingCentrePerformance,
        },
    };
}

function buildEmptyOperatorDashboard(): OperatorDashboardData {
    return {
        summary: {
            totalAssignedRequests: 0,
            newAssignedRequests: 0,
            scheduledPickups: 0,
            collectedRequests: 0,
            completedRequests: 0,
        },
        charts: {
            collectionStatistics: buildStatusDistribution(
                new Map(),
                OPERATOR_COLLECTION_STATISTICS_STATUSES
            ),
            wasteCategoryDistribution: [],
            totalCollectedWasteKg: 0,
        },
    };
}

export async function getOperatorDashboard(
    operatorId: string
): Promise<OperatorDashboardData> {
    const normalizedOperatorId =
        typeof operatorId === "string" ? operatorId.trim() : "";

    if (normalizedOperatorId.length === 0) {
        return buildEmptyOperatorDashboard();
    }

    const facets = await requests
        .aggregate<OperatorFacetRow>(
            buildOperatorFacetPipeline(normalizedOperatorId)
        )
        .toArray();

    const facet = facets[0];

    const statusCounts = new Map<string, number>();
    let totalAssignedRequests = 0;

    for (const bucket of facet?.statusCounts ?? []) {
        const count = Math.max(
            0,
            Math.trunc(toFiniteNumber(bucket.count))
        );

        totalAssignedRequests += count;

        if (typeof bucket._id === "string") {
            statusCounts.set(
                bucket._id,
                (statusCounts.get(bucket._id) ?? 0) + count
            );
        }
    }

    const summary: OperatorDashboardSummary = {
        totalAssignedRequests,
        newAssignedRequests: statusCounts.get("APPROVED") ?? 0,
        scheduledPickups: statusCounts.get("SCHEDULED") ?? 0,
        collectedRequests:
            (statusCounts.get("COLLECTED") ?? 0) +
            (statusCounts.get("AWAITING_PAYMENT") ?? 0),
        completedRequests: statusCounts.get("COMPLETED") ?? 0,
    };

    return {
        summary,
        charts: {
            collectionStatistics: buildStatusDistribution(
                statusCounts,
                OPERATOR_COLLECTION_STATISTICS_STATUSES
            ),
            wasteCategoryDistribution:
                buildWasteCategoryDistribution(
                    facet?.wasteByCategory
                ),
            totalCollectedWasteKg: roundWeight(
                facet?.wasteTotals?.[0]?.totalWeightKg
            ),
        },
    };
}
