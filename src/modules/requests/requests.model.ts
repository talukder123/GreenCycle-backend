import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export const REQUEST_STATUSES = [
    "REQUESTED",
    "APPROVED",
    "REJECTED",
    "SCHEDULED",
    "COLLECTED",
    "AWAITING_PAYMENT",
    "PAID",
    "COMPLETED",
    "CANCELLED",
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const PAYMENT_STATUSES = ["UNPAID", "PENDING", "PAID", "FAILED"] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type ItemProcessingStatus = "PENDING" | "PROCESSED";

export const REQUEST_STATUS_TRANSITIONS: Record<
    RequestStatus,
    readonly RequestStatus[]
> = {
    REQUESTED: ["APPROVED", "REJECTED", "CANCELLED"],
    APPROVED: ["SCHEDULED", "CANCELLED"],
    REJECTED: [],
    SCHEDULED: ["COLLECTED", "CANCELLED"],
    COLLECTED: ["AWAITING_PAYMENT"],
    AWAITING_PAYMENT: ["PAID"],
    PAID: ["COMPLETED"],
    COMPLETED: [],
    CANCELLED: [],
};

export function canTransitionRequestStatus(
    from: RequestStatus,
    to: RequestStatus
): boolean {
    return REQUEST_STATUS_TRANSITIONS[from].includes(to);
}

export function getCollectionRecordingStatus(
    from: RequestStatus
): "COLLECTED" | null {
    return canTransitionRequestStatus(from, "COLLECTED")
        ? "COLLECTED"
        : null;
}

export function getCollectionFinalizationStatus(
    from: RequestStatus
): "AWAITING_PAYMENT" | null {
    return canTransitionRequestStatus(from, "AWAITING_PAYMENT")
        ? "AWAITING_PAYMENT"
        : null;
}

export interface RequestItem {
    categoryId: ObjectId;
    categoryNameSnapshot: string;
    pricePerKgSnapshot: number;
    estimatedWeightKg: number;
    actualWeightKg: number | null;
    recyclableWeightKg: number | null;
    nonRecyclableWeightKg: number | null;
    recyclingCenterId?: ObjectId | null;
    recyclingCentre?: string | null;
    processingNotes?: string | null;
    processingStatus: ItemProcessingStatus;
}

export interface PickupDetails {
    address: string;
    areaId: ObjectId;
    areaNameSnapshot: string;
    preferredDate: Date;
    preferredTimeSlot: string;
    scheduledDate: Date | null;
    scheduledTimeSlot: string | null;
    instructions: string;
}

export interface RequestDocument {
    _id: ObjectId;
    requestNumber: string;
    customerId: string;
    assignedOperatorId: string | null;
    items: RequestItem[];
    pickup: PickupDetails;
    description: string;
    wasteImageUrl: string | null;
    collectionProofImageUrl: string | null;
    collectionNotes: string | null;
    estimatedFee: number;
    finalFee: number | null;
    currency: "BDT";
    status: RequestStatus;
    paymentStatus: PaymentStatus;
    rejectionReason: string | null;
    collectedAt: Date | null;
    paidAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

export type AssignedOperatorSummary = {
    id: string;
    name: string;
    phone: string;
};

export type RequestCustomerSummary = {
    id: string;
    name: string;
    email: string;
    phone: string;
};

export type RequestPaymentSummary = {
    paymentId: string;
    provider: "stripe";
    amountMinor: number;
    currency: "BDT";
    status: "PENDING" | "PAID" | "FAILED";
    failureReason: string | null;
    paymentIntentId: string | null;
    verifiedAt: Date | null;
    createdAt: Date;
};

export type RequestDetails = RequestDocument & {
    assignedOperator: AssignedOperatorSummary | null;
    customer?: RequestCustomerSummary | null;
    payment?: RequestPaymentSummary | null;
};

export type OperatorCustomerSummary = {
    name: string;
    phone: string;
};

export type OperatorRequestDetails = RequestDocument & {
    assignedOperator: AssignedOperatorSummary | null;
    customer: OperatorCustomerSummary | null;
};

export type OperatorAssignedRequestDetails = RequestDocument & {
    customer: OperatorCustomerSummary | null;
};

export type AdminRequestListItem = RequestDocument & {
    customer: RequestCustomerSummary | null;
};

export type AdminRequestListResult = {
    items: AdminRequestListItem[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
};

export type OperatorAssignedCustomerSummary = OperatorCustomerSummary;

export type OperatorAssignedRequestListItem = RequestDocument & {
    customer: OperatorAssignedCustomerSummary | null;
};

export type OperatorAssignedRequestListResult = {
    items: OperatorAssignedRequestListItem[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
};

export type RequestItemInput = {
    categoryId: string;
    estimatedWeightKg: number;
};

export type PickupInput = {
    address: string;
    areaId: string;
    preferredDate: string | Date;
    preferredTimeSlot: string;
    instructions?: string;
};

export type CreateRequestInput = {
    items: RequestItemInput[];
    pickup: PickupInput;
    description?: string;
    wasteImageUrl?: string | null;
};

export type UpdateRequestInput = {
    items?: RequestItemInput[];
    pickup?: Partial<PickupInput>;
    description?: string;
    wasteImageUrl?: string | null;
};

export type UpdateRequestStatusInput = {
    status: RequestStatus;
    rejectionReason?: string;
    operatorId?: string;
    assignedOperatorId?: string;
};

export type AssignOperatorInput = {
    operatorId?: string;
    assignedOperatorId?: string;
};

export type SchedulePickupInput = {
    scheduledDate: string | Date;
    scheduledTimeSlot: string;
};

export type CollectionItemInput = {
    categoryId: string;
    actualWeightKg: number;
};

export type RecordCollectionInput = {
    items: CollectionItemInput[];
    collectionProofImageUrl?: string | null;
    collectionNotes?: string | null;
    collectedAt?: string | Date;
};

export const requests: Collection<RequestDocument> =
    db.collection<RequestDocument>("requests");

export async function ensureRequestIndexes(): Promise<void> {
    await Promise.all([
        requests.createIndex({ requestNumber: 1 }, { unique: true }),
        requests.createIndex({ customerId: 1, createdAt: -1 }),
        requests.createIndex({
            assignedOperatorId: 1,
            status: 1,
            createdAt: -1,
        }),
        requests.createIndex({ status: 1, paymentStatus: 1, createdAt: -1 }),
        requests.createIndex({ "pickup.areaId": 1, createdAt: -1 }),
    ]);
}
