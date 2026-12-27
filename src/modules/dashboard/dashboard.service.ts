import type { Document } from "mongodb";
import { transactions } from "../payments/payments.model.js";
import {
    REQUEST_STATUSES,
    requests,
} from "../requests/requests.model.js";
import { users } from "../users/users.model.js";
import type {
    AdminDashboardData,
    CollectionRequestStatusDistributionPoint,
} from "./dashboard.model.js";

const WEIGHT_PRECISION = 3;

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

type RequestFacetRow = {
    statusCounts: StatusCountBucket[];
    monthlyRequests: MonthlyRequestBucket[];
    wasteTotals: WasteTotalBucket[];
    wasteByCategory: WasteCategoryBucket[];
    recyclingTotals: RecyclingTotalsBucket[];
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
    statusCounts: Map<string, number>
): CollectionRequestStatusDistributionPoint[] {
    return REQUEST_STATUSES.map((status) => ({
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

function buildRequestFacetPipeline(): Document[] {
    return [
        {
            $facet: {
                statusCounts: [
                    {
                        $group: {
                            _id: { $ifNull: ["$status", "UNKNOWN"] },
                            count: { $sum: 1 },
                        },
                    },
                ],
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
                wasteTotals: [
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
                ],
                wasteByCategory: [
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
                                        $arrayElemAt: [
                                            "$category.name",
                                            0,
                                        ],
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
                ],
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

    const wasteCategoryDistribution = (
        requestFacet?.wasteByCategory ?? []
    )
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
        },
    };
}
