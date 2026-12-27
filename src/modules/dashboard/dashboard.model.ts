import type { RequestStatus } from "../requests/requests.model.js";

export type AdminDashboardSummary = {
    totalCustomers: number;
    totalOperators: number;
    totalCollectionRequests: number;
    pendingRequests: number;
    scheduledPickups: number;
    completedRequests: number;
    totalWasteCollectedKg: number;
    totalRecycledWasteKg: number;
    totalRevenue: number;
};

export type MonthlyCollectionRequestPoint = {
    month: string;
    count: number;
};

export type MonthlyRevenuePoint = {
    month: string;
    revenue: number;
};

export type WasteCategoryDistributionPoint = {
    categoryId: string;
    categoryName: string;
    weightKg: number;
};

export type RecycledVsNonRecycledWastePoint = {
    key: "recycled" | "nonRecycled";
    label: string;
    weightKg: number;
};

export type CollectionRequestStatusDistributionPoint = {
    status: RequestStatus;
    count: number;
};

export type AreaCollectionStatisticsPoint = {
    areaId: string;
    areaName: string;
    totalRequests: number;
    totalCollectedWeightKg: number;
};

export type RecyclingCentrePerformancePoint = {
    recyclingCentre: string;
    processedWeightKg: number;
    processedRequests: number;
};

export type AdminDashboardCharts = {
    monthlyCollectionRequests: MonthlyCollectionRequestPoint[];
    monthlyRevenue: MonthlyRevenuePoint[];
    wasteCategoryDistribution: WasteCategoryDistributionPoint[];
    recycledVsNonRecycledWaste: RecycledVsNonRecycledWastePoint[];
    collectionRequestStatusDistribution: CollectionRequestStatusDistributionPoint[];
    areaCollectionStatistics: AreaCollectionStatisticsPoint[];
    recyclingCentrePerformance: RecyclingCentrePerformancePoint[];
};

export type AdminDashboardData = {
    summary: AdminDashboardSummary;
    charts: AdminDashboardCharts;
};

export type OperatorDashboardSummary = {
    totalAssignedRequests: number;
    newAssignedRequests: number;
    scheduledPickups: number;
    collectedRequests: number;
    completedRequests: number;
};

export type OperatorDashboardCharts = {
    collectionStatistics: CollectionRequestStatusDistributionPoint[];
    wasteCategoryDistribution: WasteCategoryDistributionPoint[];
    totalCollectedWasteKg: number;
};

export type OperatorDashboardData = {
    summary: OperatorDashboardSummary;
    charts: OperatorDashboardCharts;
};
