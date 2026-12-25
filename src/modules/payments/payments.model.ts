import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";

export const TRANSACTION_STATUSES = ["PENDING", "PAID", "FAILED"] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export type StripeProviderPayloadSafe = {
    paymentStatus: string | null;
    sessionStatus: string | null;
    mode: string | null;
};

export interface PaymentTransaction {
    _id: ObjectId;
    requestId: ObjectId;
    requestNumber: string;
    customerId: string;
    provider: "stripe";
    providerSessionId: string | null;
    providerTransactionId: string | null;
    amountMinor: number;
    currency: "BDT";
    status: TransactionStatus;
    failureReason: string | null;
    idempotencyKey: string;
    checkoutUrl: string | null;
    expiresAt: Date | null;
    verifiedAt: Date | null;
    providerPayloadSafe: StripeProviderPayloadSafe | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface PaymentDto {
    paymentId: string;
    requestId: string;
    requestNumber: string;
    provider: "stripe";
    amountMinor: number;
    currency: "BDT";
    status: TransactionStatus;
    failureReason: string | null;
    sessionId: string | null;
    paymentIntentId: string | null;
    checkoutUrl: string | null;
    expiresAt: Date | null;
    verifiedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface PaymentStatusDto {
    paymentId: string;
    requestId: string;
    requestNumber: string;
    transactionStatus: TransactionStatus;
    amountMinor: number;
    currency: "BDT";
    requestStatus: string | null;
    paymentStatus: string | null;
    paidAt: Date | null;
    verifiedAt: Date | null;
    failureReason: string | null;
}

export interface PaymentListResult {
    items: PaymentDto[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
}

export interface InitiatePaymentInput {
    requestId?: unknown;
}

export interface PaymentWebhookResult {
    processed: boolean;
    reason: string | null;
}

export const transactions: Collection<PaymentTransaction> =
    db.collection<PaymentTransaction>("transactions");

export async function ensurePaymentIndexes(): Promise<void> {
    await Promise.all([
        transactions.createIndex({ idempotencyKey: 1 }, { unique: true }),
        transactions.createIndex(
            { providerSessionId: 1 },
            {
                unique: true,
                partialFilterExpression: {
                    providerSessionId: { $type: "string" },
                },
            }
        ),
        transactions.createIndex(
            { providerTransactionId: 1 },
            {
                unique: true,
                partialFilterExpression: {
                    providerTransactionId: { $type: "string" },
                },
            }
        ),
        transactions.createIndex({ requestId: 1, createdAt: -1 }),
        transactions.createIndex(
            { requestId: 1 },
            {
                unique: true,
                partialFilterExpression: { status: "PAID" },
                name: "unique_paid_transaction_per_request",
            }
        ),
    ]);
}
