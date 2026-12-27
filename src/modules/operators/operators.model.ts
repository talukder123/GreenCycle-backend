import type { Collection } from "mongodb";
import { db } from "../../config/database.js";
import type {
    PaymentStatus,
    RequestStatus,
} from "../requests/requests.model.js";
import type { UserDocument } from "../users/users.model.js";

export interface OperatorDocument extends UserDocument {
    isBlocked?: boolean | null;
}

export interface OperatorCollectionStats {
    totalAssignedRequests: number;
    completedRequests: number;
    paidRequests: number;
    totalCollectedWeightKg: number;
    totalRecycledWeightKg: number;
}

export interface OperatorAssignedRequestSummary {
    id: string;
    requestNumber: string;
    customerName: string;
    status: RequestStatus;
    paymentStatus: PaymentStatus;
    preferredDate: Date | null;
    scheduledDate: Date | null;
    estimatedFee: number;
    finalFee: number | null;
    collectedAt: Date | null;
    createdAt: Date | null;
}

export interface OperatorProfile {
    id: string;
    name: string;
    email: string;
    phone: string;
    image: string | null;
    role: "operator";
    emailVerified: boolean;
    isBlocked: boolean;
    createdAt: Date | null;
    updatedAt: Date | null;
    assignedRequestCount?: number;
    stats?: OperatorCollectionStats;
}

export type CreateOperatorInput = {
    name: string;
    email: string;
    phone: string;
    password: string;
};

export type UpdateOperatorInput = {
    name?: string;
    phone?: string;
    image?: string | null;
    isBlocked?: boolean;
};

export type UpdateOperatorStatusInput = {
    isBlocked: boolean;
};

export const operators: Collection<OperatorDocument> = db.collection<OperatorDocument>("user");
