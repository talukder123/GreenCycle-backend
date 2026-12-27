import Stripe from "stripe";
import { MongoServerError, ObjectId, type Filter } from "mongodb";
import type { AuthenticatedUser } from "../../types/auth.js";
import {
    getStripeClient,
    getStripeWebhookSecret,
} from "../../config/stripe.js";
import * as notificationService from "../notifications/notifications.service.js";
import {
    canTransitionRequestStatus,
    requests,
    type RequestDocument,
} from "../requests/requests.model.js";
import {
    TRANSACTION_STATUSES,
    transactions,
    type InitiatePaymentInput,
    type PaymentDto,
    type PaymentListResult,
    type PaymentStatusDto,
    type PaymentTransaction,
    type PaymentWebhookResult,
    type StripeProviderPayloadSafe,
    type TransactionStatus,
} from "./payments.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const STRIPE_CURRENCY_LOWER = "bdt";
const CHECKOUT_SESSION_EXPIRY_SECONDS = 60 * 60;
const PENDING_WITHOUT_SESSION_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_PAGE_LIMIT = 100;

const STRIPE_WEBHOOK_EVENTS = new Set([
    "checkout.session.completed",
    "checkout.session.expired",
    "checkout.session.async_payment_succeeded",
    "checkout.session.async_payment_failed",
]);

function parseObjectId(value: unknown, message: string): ObjectId {
    if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value.trim())) {
        throw new Error(message);
    }

    return new ObjectId(value.trim());
}

function parsePaymentId(paymentId: string): ObjectId {
    return parseObjectId(paymentId, "Invalid payment ID");
}

function parseRequestId(requestId: unknown): ObjectId {
    return parseObjectId(requestId, "Invalid request ID");
}

function getClientUrl(): string {
    const value = process.env.CLIENT_URL?.trim();

    if (value) {
        return value.replace(/\/+$/, "");
    }

    if (process.env.NODE_ENV === "production") {
        throw new Error("Payment client URL is not configured.");
    }

    return "http://localhost:3000";
}

function roundMoneyToMinorUnits(value: number): number {
    return Math.round((value + Number.EPSILON) * 100);
}

function toPaymentDto(transaction: PaymentTransaction): PaymentDto {
    return {
        paymentId: transaction._id.toHexString(),
        requestId: transaction.requestId.toHexString(),
        requestNumber: transaction.requestNumber,
        provider: transaction.provider,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        status: transaction.status,
        failureReason: transaction.failureReason,
        sessionId: transaction.providerSessionId,
        paymentIntentId: transaction.providerTransactionId,
        checkoutUrl: transaction.checkoutUrl,
        expiresAt: transaction.expiresAt,
        verifiedAt: transaction.verifiedAt,
        createdAt: transaction.createdAt,
        updatedAt: transaction.updatedAt,
    };
}

function buildSafeProviderPayload(
    session: Stripe.Checkout.Session
): StripeProviderPayloadSafe {
    return {
        paymentStatus:
            typeof session.payment_status === "string"
                ? session.payment_status
                : null,
        sessionStatus:
            typeof session.status === "string" ? session.status : null,
        mode: typeof session.mode === "string" ? session.mode : null,
    };
}

function getPaymentIntentId(
    session: Stripe.Checkout.Session
): string | null {
    const paymentIntent = session.payment_intent;

    if (typeof paymentIntent === "string") {
        return paymentIntent;
    }

    if (
        paymentIntent &&
        typeof paymentIntent === "object" &&
        "id" in paymentIntent &&
        typeof paymentIntent.id === "string"
    ) {
        return paymentIntent.id;
    }

    return null;
}

function getSessionMetadataValue(
    session: Stripe.Checkout.Session,
    key: string
): string | null {
    const value = session.metadata?.[key];

    return typeof value === "string" && value.trim().length > 0
        ? value.trim()
        : null;
}

function mapStripeCreationError(error: unknown): Error {
    if (
        error instanceof Error &&
        error.message === "Stripe is not configured on the server."
    ) {
        return new Error("Payment service is not configured.");
    }

    if (error instanceof Stripe.errors.StripeError) {
        console.error("Stripe Checkout Session creation failed", {
            type: error.type,
            code: error.code ?? null,
            message: error.message,
        });

        if (
            error instanceof Stripe.errors.StripeAuthenticationError ||
            error instanceof Stripe.errors.StripeConnectionError ||
            error instanceof Stripe.errors.StripeAPIError ||
            error instanceof Stripe.errors.StripeRateLimitError
        ) {
            return new Error("Payment service is temporarily unavailable.");
        }

        if (error instanceof Stripe.errors.StripeInvalidRequestError) {
            return new Error(
                "Payment session could not be created for this request"
            );
        }
    }

    return new Error("Failed to create payment session");
}

async function revertPaymentClaim(
    requestId: ObjectId,
    customerId: string,
    previousPaymentStatus: "UNPAID" | "FAILED"
): Promise<void> {
    await requests.updateOne(
        {
            _id: requestId,
            customerId,
            status: "AWAITING_PAYMENT",
            paymentStatus: "PENDING",
        },
        {
            $set: {
                paymentStatus: previousPaymentStatus,
                updatedAt: new Date(),
            },
        }
    );
}

async function markAttemptFailed(
    transactionId: ObjectId,
    requestId: ObjectId,
    customerId: string,
    reason: string
): Promise<void> {
    const now = new Date();

    await transactions.updateOne(
        { _id: transactionId, status: "PENDING" },
        {
            $set: {
                status: "FAILED",
                failureReason: reason,
                updatedAt: now,
            },
        }
    );

    await requests.updateOne(
        {
            _id: requestId,
            customerId,
            status: "AWAITING_PAYMENT",
            paymentStatus: "PENDING",
        },
        {
            $set: {
                paymentStatus: "FAILED",
                updatedAt: now,
            },
        }
    );
}

function getTerminalFailureReason(
    session: Stripe.Checkout.Session
): string | null {
    if (session.status === "expired") {
        return "CHECKOUT_EXPIRED";
    }

    const paymentIntent = session.payment_intent;

    if (paymentIntent && typeof paymentIntent === "object") {
        if (paymentIntent.status === "canceled") {
            return "CHECKOUT_SESSION_CANCELED";
        }

        if (
            session.status === "complete" &&
            session.payment_status === "unpaid" &&
            paymentIntent.status === "requires_payment_method" &&
            Boolean(paymentIntent.last_payment_error)
        ) {
            return "ASYNC_PAYMENT_FAILED";
        }
    }

    return null;
}

async function failPendingTransactionAndClearRequest(
    transaction: PaymentTransaction,
    session: Stripe.Checkout.Session | null,
    failureReason: string
): Promise<void> {
    const now = new Date();
    const transactionFilter: Filter<PaymentTransaction> = {
        _id: transaction._id,
        providerSessionId: transaction.providerSessionId,
        status: "PENDING",
    };
    const transactionUpdates: Record<string, unknown> = {
        status: "FAILED",
        failureReason,
        updatedAt: now,
    };

    if (session) {
        transactionUpdates.providerTransactionId =
            getPaymentIntentId(session);
        transactionUpdates.providerPayloadSafe =
            buildSafeProviderPayload(session);
    }

    const updatedTransaction = await transactions.findOneAndUpdate(
        transactionFilter,
        { $set: transactionUpdates },
        { returnDocument: "after" }
    );
    let currentTransaction = updatedTransaction;

    if (!currentTransaction) {
        currentTransaction = await transactions.findOne({
            _id: transaction._id,
        });

        if (!currentTransaction) {
            console.error(
                "Pending payment recovery failed: transaction was not found",
                {
                    transactionId: transaction._id.toHexString(),
                    requestId: transaction.requestId.toHexString(),
                }
            );
            throw new Error(
                "A payment is already in progress for this request"
            );
        }

        if (currentTransaction.status === "PAID") {
            throw new Error("Request has already been paid");
        }

        if (currentTransaction.status !== "FAILED") {
            console.error(
                "Pending payment recovery failed: transaction is not terminally failed",
                {
                    transactionId: transaction._id.toHexString(),
                    status: currentTransaction.status,
                }
            );
            throw new Error(
                "A payment is already in progress for this request"
            );
        }
    }

    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: transaction.requestId,
            customerId: transaction.customerId,
            status: "AWAITING_PAYMENT",
            paymentStatus: "PENDING",
        },
        {
            $set: {
                paymentStatus: "FAILED",
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        const latestRequest = await requests.findOne({
            _id: transaction.requestId,
            customerId: transaction.customerId,
        });

        if (!latestRequest) {
            console.error(
                "Pending payment recovery failed: request was not found",
                {
                    transactionId: transaction._id.toHexString(),
                    requestId: transaction.requestId.toHexString(),
                }
            );
            throw new Error("Request not found");
        }

        if (
            latestRequest.status === "PAID" ||
            latestRequest.paymentStatus === "PAID"
        ) {
            throw new Error("Request has already been paid");
        }

        if (
            latestRequest.paymentStatus !== "FAILED" &&
            latestRequest.paymentStatus !== "UNPAID"
        ) {
            console.error(
                "Pending payment recovery failed: request payment state is not retryable",
                {
                    transactionId: transaction._id.toHexString(),
                    requestId: transaction.requestId.toHexString(),
                    requestStatus: latestRequest.status,
                    paymentStatus: latestRequest.paymentStatus,
                }
            );
            throw new Error(
                "A payment is already in progress for this request"
            );
        }
    }

    const remainingPendingTransactions = await transactions.countDocuments({
        requestId: transaction.requestId,
        status: "PENDING",
    });

    if (remainingPendingTransactions > 0) {
        throw new Error("A payment is already in progress for this request");
    }
}

async function recoverPendingPaymentIfStale(
    request: RequestDocument,
    customerId: string
): Promise<void> {
    const now = new Date();
    const latestPendingTransaction = await transactions
        .find({
            requestId: request._id,
            status: "PENDING",
        })
        .sort({ createdAt: -1 })
        .limit(1)
        .next();

    if (!latestPendingTransaction) {
        const requestUpdatedAt =
            request.updatedAt instanceof Date
                ? request.updatedAt
                : new Date(0);
        const timeoutCutoff = new Date(
            now.getTime() - PENDING_WITHOUT_SESSION_TIMEOUT_MS
        );

        if (requestUpdatedAt.getTime() > timeoutCutoff.getTime()) {
            throw new Error(
                "A payment is already in progress for this request"
            );
        }

        const clearedRequest = await requests.findOneAndUpdate(
            {
                _id: request._id,
                customerId,
                status: "AWAITING_PAYMENT",
                paymentStatus: "PENDING",
                updatedAt: { $lte: timeoutCutoff },
            },
            {
                $set: {
                    paymentStatus: "FAILED",
                    updatedAt: now,
                },
            },
            { returnDocument: "after" }
        );

        if (!clearedRequest) {
            throw new Error(
                "A payment is already in progress for this request"
            );
        }

        return;
    }

    if (!latestPendingTransaction.providerSessionId) {
        const transactionCreatedAt =
            latestPendingTransaction.createdAt instanceof Date
                ? latestPendingTransaction.createdAt
                : new Date(0);
        const timeoutCutoff = new Date(
            now.getTime() - PENDING_WITHOUT_SESSION_TIMEOUT_MS
        );

        if (transactionCreatedAt.getTime() > timeoutCutoff.getTime()) {
            throw new Error(
                "A payment is already in progress for this request"
            );
        }

        await failPendingTransactionAndClearRequest(
            latestPendingTransaction,
            null,
            "CHECKOUT_SESSION_NOT_CREATED"
        );
        return;
    }

    let session: Stripe.Checkout.Session;

    try {
        const stripe = getStripeClient();
        session = await stripe.checkout.sessions.retrieve(
            latestPendingTransaction.providerSessionId,
            { expand: ["payment_intent"] }
        );
    } catch (error) {
        if (
            error instanceof Stripe.errors.StripeInvalidRequestError &&
            (error.code === "resource_missing" || error.statusCode === 404)
        ) {
            await failPendingTransactionAndClearRequest(
                latestPendingTransaction,
                null,
                "CHECKOUT_SESSION_MISSING"
            );
            return;
        }

        if (error instanceof Stripe.errors.StripeError) {
            console.error(
                "Stripe Checkout Session recovery retrieval failed",
                {
                    transactionId:
                        latestPendingTransaction._id.toHexString(),
                    sessionId: latestPendingTransaction.providerSessionId,
                    type: error.type,
                    code: error.code ?? null,
                    message: error.message,
                }
            );

            if (
                error instanceof Stripe.errors.StripeAuthenticationError ||
                error instanceof Stripe.errors.StripeConnectionError ||
                error instanceof Stripe.errors.StripeAPIError ||
                error instanceof Stripe.errors.StripeRateLimitError
            ) {
                throw new Error(
                    "Payment service is temporarily unavailable."
                );
            }
        }

        throw new Error(
            "A payment is already in progress for this request"
        );
    }

    if (
        session.status === "complete" &&
        session.payment_status === "paid"
    ) {
        const result = await processPaymentSuccess(
            latestPendingTransaction,
            session
        );

        if (
            result.processed ||
            result.reason === "duplicate_paid_transaction_requires_reconciliation"
        ) {
            throw new Error("Request has already been paid");
        }

        console.error(
            "Stripe pending payment session is paid but reconciliation did not complete",
            {
                transactionId: latestPendingTransaction._id.toHexString(),
                sessionId: session.id,
                reason: result.reason,
            }
        );
        throw new Error("Payment reconciliation is required.");
    }

    const terminalFailureReason = getTerminalFailureReason(session);

    if (terminalFailureReason) {
        await failPendingTransactionAndClearRequest(
            latestPendingTransaction,
            session,
            terminalFailureReason
        );
        return;
    }

    throw new Error("A payment is already in progress for this request");
}

export async function initiatePayment(
    customerId: string,
    paymentData: InitiatePaymentInput
): Promise<PaymentDto> {
    if (
        !paymentData ||
        typeof paymentData !== "object" ||
        Array.isArray(paymentData)
    ) {
        throw new Error("Invalid request ID");
    }

    const requestId = parseRequestId(paymentData.requestId);
    let existingRequest = await requests.findOne({
        _id: requestId,
        customerId,
    });

    if (!existingRequest) {
        throw new Error("Request not found");
    }

    if (
        existingRequest.status === "PAID" ||
        existingRequest.paymentStatus === "PAID"
    ) {
        throw new Error("Request has already been paid");
    }

    if (existingRequest.status !== "AWAITING_PAYMENT") {
        throw new Error("Request is not eligible for payment");
    }

    const pendingTransactionExists = await transactions.findOne(
        { requestId, status: "PENDING" },
        { projection: { _id: 1 } }
    );

    if (
        existingRequest.paymentStatus === "PENDING" ||
        pendingTransactionExists
    ) {
        await recoverPendingPaymentIfStale(existingRequest, customerId);

        existingRequest = await requests.findOne({
            _id: requestId,
            customerId,
        });

        if (!existingRequest) {
            throw new Error("Request not found");
        }

        if (
            existingRequest.status === "PAID" ||
            existingRequest.paymentStatus === "PAID"
        ) {
            throw new Error("Request has already been paid");
        }

        if (existingRequest.status !== "AWAITING_PAYMENT") {
            throw new Error("Request is not eligible for payment");
        }
    }

    if (
        existingRequest.paymentStatus === "PENDING" ||
        (existingRequest.paymentStatus !== "UNPAID" &&
            existingRequest.paymentStatus !== "FAILED")
    ) {
        throw new Error("Request is not eligible for payment");
    }

    const clientUrl = getClientUrl();
    const previousPaymentStatus = existingRequest.paymentStatus;
    const paidTransaction = await transactions.findOne(
        { requestId, status: "PAID" },
        { projection: { _id: 1 } }
    );

    if (paidTransaction) {
        throw new Error("Request has already been paid");
    }

    const now = new Date();
    const claimedRequest = await requests.findOneAndUpdate(
        {
            _id: requestId,
            customerId,
            status: "AWAITING_PAYMENT",
            paymentStatus: { $in: ["UNPAID", "FAILED"] },
        },
        {
            $set: {
                paymentStatus: "PENDING",
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    if (!claimedRequest) {
        const latestRequest = await requests.findOne({
            _id: requestId,
            customerId,
        });

        if (!latestRequest) {
            throw new Error("Request not found");
        }

        if (
            latestRequest.status === "PAID" ||
            latestRequest.paymentStatus === "PAID"
        ) {
            throw new Error("Request has already been paid");
        }

        if (latestRequest.paymentStatus === "PENDING") {
            throw new Error("A payment is already in progress for this request");
        }

        throw new Error("Request is not eligible for payment");
    }

    const finalFee = claimedRequest.finalFee;

    if (
        typeof finalFee !== "number" ||
        !Number.isFinite(finalFee) ||
        finalFee <= 0
    ) {
        await revertPaymentClaim(
            requestId,
            customerId,
            previousPaymentStatus
        );
        throw new Error("Request has no valid payable amount");
    }

    if (claimedRequest.currency !== "BDT") {
        await revertPaymentClaim(
            requestId,
            customerId,
            previousPaymentStatus
        );
        throw new Error("Request currency is not supported for payment");
    }

    const amountMinor = roundMoneyToMinorUnits(finalFee);

    if (
        !Number.isFinite(amountMinor) ||
        !Number.isSafeInteger(amountMinor) ||
        amountMinor <= 0
    ) {
        await revertPaymentClaim(
            requestId,
            customerId,
            previousPaymentStatus
        );
        throw new Error("Request has no valid payable amount");
    }

    const transactionId = new ObjectId();
    const idempotencyKey = `checkout:${requestId.toHexString()}:${transactionId.toHexString()}`;
    const transaction: PaymentTransaction = {
        _id: transactionId,
        requestId,
        requestNumber: claimedRequest.requestNumber,
        customerId,
        provider: "stripe",
        providerSessionId: null,
        providerTransactionId: null,
        amountMinor,
        currency: "BDT",
        status: "PENDING",
        failureReason: null,
        idempotencyKey,
        checkoutUrl: null,
        expiresAt: null,
        verifiedAt: null,
        providerPayloadSafe: null,
        createdAt: now,
        updatedAt: now,
    };

    try {
        await transactions.insertOne(transaction);
    } catch (error) {
        await revertPaymentClaim(
            requestId,
            customerId,
            previousPaymentStatus
        );
        throw error;
    }

    let createdSession: Stripe.Checkout.Session | null = null;

    try {
        const stripe = getStripeClient();
        const expiresAtUnix =
            Math.floor(Date.now() / 1000) + CHECKOUT_SESSION_EXPIRY_SECONDS;
        const successUrl = `${clientUrl}/dashboard/payments/result?payment_id=${transactionId.toHexString()}&session_id={CHECKOUT_SESSION_ID}`;
        const cancelUrl = `${clientUrl}/dashboard/requests/${requestId.toHexString()}?payment=cancelled`;

        createdSession = await stripe.checkout.sessions.create(
            {
                mode: "payment",
                line_items: [
                    {
                        price_data: {
                            currency: STRIPE_CURRENCY_LOWER,
                            product_data: {
                                name: `GreenCycle Collection Request ${claimedRequest.requestNumber}`,
                            },
                            unit_amount: amountMinor,
                        },
                        quantity: 1,
                    },
                ],
                success_url: successUrl,
                cancel_url: cancelUrl,
                client_reference_id: requestId.toHexString(),
                metadata: {
                    transactionId: transactionId.toHexString(),
                    requestId: requestId.toHexString(),
                    customerId,
                },
                expires_at: expiresAtUnix,
            },
            { idempotencyKey }
        );

        if (!createdSession.url) {
            throw new Error("Stripe Checkout Session did not return a URL.");
        }

        const updatedTransaction = await transactions.findOneAndUpdate(
            {
                _id: transactionId,
                status: "PENDING",
            },
            {
                $set: {
                    providerSessionId: createdSession.id,
                    checkoutUrl: createdSession.url,
                    expiresAt: new Date(createdSession.expires_at * 1000),
                    updatedAt: new Date(),
                },
            },
            { returnDocument: "after" }
        );

        if (!updatedTransaction) {
            throw new Error(
                "Failed to attach Stripe Checkout Session to transaction."
            );
        }

        return toPaymentDto(updatedTransaction);
    } catch (error) {
        if (createdSession?.id) {
            try {
                await getStripeClient().checkout.sessions.expire(
                    createdSession.id
                );
            } catch {
                // Best-effort cleanup; the original failure is reported below.
            }
        }

        await markAttemptFailed(
            transactionId,
            requestId,
            customerId,
            "CHECKOUT_CREATION_FAILED"
        );

        throw mapStripeCreationError(error);
    }
}

function parsePagination(query: Record<string, unknown>): {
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

export async function getMyPayments(
    customerId: string,
    rawQuery: unknown
): Promise<PaymentListResult> {
    const query: Record<string, unknown> =
        rawQuery && typeof rawQuery === "object" && !Array.isArray(rawQuery)
            ? (rawQuery as Record<string, unknown>)
            : {};

    const { page, limit } = parsePagination(query);
    const filter: Filter<PaymentTransaction> = { customerId };
    const rawStatus = query.status;

    if (rawStatus !== undefined && rawStatus !== "") {
        if (
            typeof rawStatus !== "string" ||
            !(TRANSACTION_STATUSES as readonly string[]).includes(rawStatus)
        ) {
            throw new Error("Invalid payment status filter");
        }

        filter.status = rawStatus as TransactionStatus;
    }

    const [items, totalItems] = await Promise.all([
        transactions
            .find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
        transactions.countDocuments(filter),
    ]);

    return {
        items: items.map(toPaymentDto),
        page,
        limit,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
    };
}

async function findPaymentForUser(
    paymentId: string,
    user: AuthenticatedUser
): Promise<PaymentTransaction> {
    const objectId = parsePaymentId(paymentId);
    const filter: Filter<PaymentTransaction> =
        user.role === "admin"
            ? { _id: objectId }
            : { _id: objectId, customerId: user.id };
    const transaction = await transactions.findOne(filter);

    if (!transaction) {
        throw new Error("Payment not found");
    }

    return transaction;
}

export async function getPaymentById(
    paymentId: string,
    user: AuthenticatedUser
): Promise<PaymentDto> {
    const transaction = await findPaymentForUser(paymentId, user);

    return toPaymentDto(transaction);
}

export async function getPaymentStatus(
    paymentId: string,
    user: AuthenticatedUser
): Promise<PaymentStatusDto> {
    const transaction = await findPaymentForUser(paymentId, user);
    const request = await requests.findOne(
        { _id: transaction.requestId },
        {
            projection: {
                status: 1,
                paymentStatus: 1,
                paidAt: 1,
            },
        }
    );

    return {
        paymentId: transaction._id.toHexString(),
        requestId: transaction.requestId.toHexString(),
        requestNumber: transaction.requestNumber,
        transactionStatus: transaction.status,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        requestStatus: request?.status ?? null,
        paymentStatus: request?.paymentStatus ?? null,
        paidAt: request?.paidAt ?? null,
        verifiedAt: transaction.verifiedAt,
        failureReason: transaction.failureReason,
    };
}

async function findMatchingTransaction(
    session: Stripe.Checkout.Session
): Promise<PaymentTransaction | null> {
    const transactionId = getSessionMetadataValue(session, "transactionId");
    const metadataRequestId = getSessionMetadataValue(session, "requestId");
    const metadataCustomerId = getSessionMetadataValue(session, "customerId");

    if (
        !transactionId ||
        !OBJECT_ID_PATTERN.test(transactionId) ||
        !metadataRequestId ||
        !metadataCustomerId
    ) {
        return null;
    }

    const transaction = await transactions.findOne({
        _id: new ObjectId(transactionId),
        providerSessionId: session.id,
    });

    if (!transaction) {
        return null;
    }

    if (
        transaction.requestId.toHexString() !== metadataRequestId ||
        transaction.customerId !== metadataCustomerId ||
        session.client_reference_id !== metadataRequestId ||
        session.mode !== "payment" ||
        session.amount_total !== transaction.amountMinor ||
        (typeof session.currency === "string"
            ? session.currency.toLowerCase()
            : "") !== transaction.currency.toLowerCase()
    ) {
        return null;
    }

    return transaction;
}

function isDuplicateKeyError(error: unknown): boolean {
    return error instanceof MongoServerError && error.code === 11000;
}

async function processPaymentSuccess(
    transaction: PaymentTransaction,
    session: Stripe.Checkout.Session
): Promise<PaymentWebhookResult> {
    const providerTransactionId = getPaymentIntentId(session);
    const existingPaidTransaction = await transactions.findOne(
        {
            requestId: transaction.requestId,
            status: "PAID",
            _id: { $ne: transaction._id },
        },
        { projection: { _id: 1 } }
    );

    if (existingPaidTransaction) {
        console.error(
            "Stripe duplicate paid transaction requires manual reconciliation/refund",
            {
                reconciliationRequired: true,
                transactionId: transaction._id.toHexString(),
                existingPaidTransactionId:
                    existingPaidTransaction._id.toHexString(),
                requestId: transaction.requestId.toHexString(),
            }
        );

        const now = new Date();

        await transactions.updateOne(
            { _id: transaction._id, status: { $in: ["PENDING", "FAILED"] } },
            {
                $set: {
                    status: "FAILED",
                    failureReason: "DUPLICATE_PAYMENT",
                    providerTransactionId,
                    verifiedAt: now,
                    providerPayloadSafe: buildSafeProviderPayload(session),
                    updatedAt: now,
                },
            }
        );

        return {
            processed: false,
            reason: "duplicate_paid_transaction_requires_reconciliation",
        };
    }

    const now = new Date();
    let currentTransaction: PaymentTransaction = transaction;

    if (transaction.status !== "PAID") {
        const previousStatus = transaction.status;

        try {
            const updatedTransaction = await transactions.findOneAndUpdate(
                {
                    _id: transaction._id,
                    providerSessionId: session.id,
                    status: { $in: ["PENDING", "FAILED"] },
                },
                {
                    $set: {
                        status: "PAID",
                        failureReason: null,
                        providerTransactionId,
                        verifiedAt: now,
                        providerPayloadSafe: buildSafeProviderPayload(session),
                        updatedAt: now,
                    },
                },
                { returnDocument: "after" }
            );

            if (updatedTransaction) {
                currentTransaction = updatedTransaction;

                if (previousStatus === "FAILED") {
                    console.warn(
                        "Stripe late successful payment reconciled a previously failed transaction",
                        {
                            transactionId: transaction._id.toHexString(),
                            requestId: transaction.requestId.toHexString(),
                        }
                    );
                }
            } else {
                const latestTransaction = await transactions.findOne({
                    _id: transaction._id,
                });

                if (!latestTransaction) {
                    console.error(
                        "Verified Stripe payment requires transaction reconciliation: transaction not found",
                        {
                            transactionId: transaction._id.toHexString(),
                            requestId: transaction.requestId.toHexString(),
                        }
                    );
                    throw new Error(
                        "Verified Stripe payment requires transaction reconciliation."
                    );
                }

                if (latestTransaction.status === "PAID") {
                    currentTransaction = latestTransaction;
                } else {
                    console.error(
                        "Verified Stripe payment requires transaction reconciliation: transaction update conflict",
                        {
                            transactionId: transaction._id.toHexString(),
                            status: latestTransaction.status,
                        }
                    );
                    throw new Error(
                        "Verified Stripe payment requires transaction reconciliation."
                    );
                }
            }
        } catch (error) {
            if (isDuplicateKeyError(error)) {
                console.error(
                    "Stripe duplicate paid transaction requires manual reconciliation/refund",
                    {
                        reconciliationRequired: true,
                        transactionId: transaction._id.toHexString(),
                        requestId: transaction.requestId.toHexString(),
                    }
                );

                await transactions.updateOne(
                    {
                        _id: transaction._id,
                        status: { $in: ["PENDING", "FAILED"] },
                    },
                    {
                        $set: {
                            status: "FAILED",
                            failureReason: "DUPLICATE_PAYMENT",
                            providerTransactionId,
                            verifiedAt: now,
                            providerPayloadSafe:
                                buildSafeProviderPayload(session),
                            updatedAt: now,
                        },
                    }
                );

                return {
                    processed: false,
                    reason: "duplicate_paid_transaction_requires_reconciliation",
                };
            }

            throw error;
        }
    }

    const existingRequest = await requests.findOne({
        _id: currentTransaction.requestId,
    });

    if (!existingRequest) {
        console.error(
            "Verified Stripe payment requires request reconciliation: request was not found",
            {
                reconciliationRequired: true,
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
            }
        );
        throw new Error(
            "Verified Stripe payment requires request reconciliation."
        );
    }

    if (
        existingRequest.status === "PAID" &&
        existingRequest.paymentStatus === "PAID"
    ) {
        return { processed: true, reason: null };
    }

    if (
        existingRequest.status !== "AWAITING_PAYMENT" &&
        existingRequest.status !== "PAID"
    ) {
        console.error(
            "Verified Stripe payment requires request reconciliation: request is not in a payable state",
            {
                reconciliationRequired: true,
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
                requestStatus: existingRequest.status,
            }
        );
        throw new Error(
            "Verified Stripe payment requires request reconciliation."
        );
    }

    if (
        existingRequest.status === "AWAITING_PAYMENT" &&
        !canTransitionRequestStatus(existingRequest.status, "PAID")
    ) {
        console.error(
            "Verified Stripe payment requires request reconciliation: status transition is not allowed",
            {
                reconciliationRequired: true,
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
            }
        );
        throw new Error(
            "Verified Stripe payment requires request reconciliation."
        );
    }

    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: currentTransaction.requestId,
            customerId: currentTransaction.customerId,
            status: { $in: ["AWAITING_PAYMENT", "PAID"] },
            paymentStatus: { $ne: "PAID" },
        },
        {
            $set: {
                status: "PAID",
                paymentStatus: "PAID",
                paidAt: now,
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    if (!updatedRequest) {
        const latestRequest = await requests.findOne({
            _id: currentTransaction.requestId,
        });

        if (
            latestRequest &&
            latestRequest.status === "PAID" &&
            latestRequest.paymentStatus === "PAID"
        ) {
            return { processed: true, reason: null };
        }

        console.error(
            "Verified Stripe payment requires request reconciliation: request update conflict",
            {
                reconciliationRequired: true,
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
                requestStatus: latestRequest?.status ?? null,
                paymentStatus: latestRequest?.paymentStatus ?? null,
            }
        );
        throw new Error(
            "Verified Stripe payment requires request reconciliation."
        );
    }

    await notificationService.createNotifications([
        {
            userId: updatedRequest.customerId,
            type: "PAYMENT_COMPLETED",
            title: "Payment completed",
            message: `Payment for request ${updatedRequest.requestNumber} has been completed.`,
            relatedRequestId: updatedRequest._id,
        },
    ]);

    return { processed: true, reason: null };
}

async function processPaymentFailure(
    transaction: PaymentTransaction,
    session: Stripe.Checkout.Session,
    failureReason: string
): Promise<PaymentWebhookResult> {
    const now = new Date();
    const providerTransactionId = getPaymentIntentId(session);

    const updatedTransaction = await transactions.findOneAndUpdate(
        {
            _id: transaction._id,
            providerSessionId: session.id,
            status: "PENDING",
        },
        {
            $set: {
                status: "FAILED",
                failureReason,
                providerTransactionId,
                providerPayloadSafe: buildSafeProviderPayload(session),
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    let currentTransaction = updatedTransaction;

    if (!currentTransaction) {
        currentTransaction = await transactions.findOne({
            _id: transaction._id,
        });

        if (!currentTransaction) {
            console.error(
                "Stripe payment failure requires transaction reconciliation: transaction not found",
                {
                    transactionId: transaction._id.toHexString(),
                    requestId: transaction.requestId.toHexString(),
                }
            );
            return { processed: false, reason: "transaction_not_found" };
        }

        if (currentTransaction.status === "PAID") {
            console.error(
                "Stripe failure event ignored because transaction is already PAID",
                {
                    transactionId: transaction._id.toHexString(),
                    requestId: transaction.requestId.toHexString(),
                }
            );
            return { processed: false, reason: "transaction_already_paid" };
        }

        if (currentTransaction.status !== "FAILED") {
            console.error(
                "Stripe payment failure requires transaction reconciliation: transaction is still pending",
                {
                    transactionId: transaction._id.toHexString(),
                    status: currentTransaction.status,
                }
            );
            throw new Error(
                "Stripe payment failure requires transaction reconciliation."
            );
        }
    }

    const updatedRequest = await requests.findOneAndUpdate(
        {
            _id: currentTransaction.requestId,
            customerId: currentTransaction.customerId,
            status: "AWAITING_PAYMENT",
            paymentStatus: "PENDING",
        },
        {
            $set: {
                paymentStatus: "FAILED",
                updatedAt: now,
            },
        },
        { returnDocument: "after" }
    );

    if (updatedRequest) {
        return { processed: true, reason: null };
    }

    const latestRequest = await requests.findOne({
        _id: currentTransaction.requestId,
        customerId: currentTransaction.customerId,
    });

    if (!latestRequest) {
        console.error(
            "Stripe payment failure recorded but request was not found",
            {
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
            }
        );
        return { processed: false, reason: "request_not_found" };
    }

    if (
        latestRequest.status === "PAID" ||
        latestRequest.paymentStatus === "PAID"
    ) {
        console.error(
            "Stripe failure event ignored because request is already PAID",
            {
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
            }
        );
        return { processed: false, reason: "request_already_paid" };
    }

    if (
        latestRequest.paymentStatus === "FAILED" ||
        latestRequest.paymentStatus === "UNPAID"
    ) {
        return { processed: true, reason: null };
    }

    if (latestRequest.status !== "AWAITING_PAYMENT") {
        console.error(
            "Stripe payment failure recorded but request is not in a payment-pending state",
            {
                transactionId: currentTransaction._id.toHexString(),
                requestId: currentTransaction.requestId.toHexString(),
                requestStatus: latestRequest.status,
                paymentStatus: latestRequest.paymentStatus,
            }
        );
        return { processed: false, reason: "request_not_payment_pending" };
    }

    console.error(
        "Stripe payment failure could not clear request paymentStatus",
        {
            transactionId: currentTransaction._id.toHexString(),
            requestId: currentTransaction.requestId.toHexString(),
            requestStatus: latestRequest.status,
            paymentStatus: latestRequest.paymentStatus,
        }
    );
    throw new Error(
        "Stripe payment failure requires request reconciliation."
    );
}

export async function processStripeWebhookEvent(
    event: Stripe.Event
): Promise<PaymentWebhookResult> {
    if (!STRIPE_WEBHOOK_EVENTS.has(event.type)) {
        return { processed: false, reason: "ignored_event_type" };
    }

    const eventSession = event.data.object as Stripe.Checkout.Session;

    if (!eventSession || typeof eventSession.id !== "string") {
        return { processed: false, reason: "invalid_session" };
    }

    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.retrieve(
        eventSession.id,
        { expand: ["payment_intent"] }
    );
    const transaction = await findMatchingTransaction(session);

    if (!transaction) {
        console.error(
            "Stripe webhook skipped: session does not match a stored transaction",
            {
                eventId: event.id,
                eventType: event.type,
                sessionId: session.id,
            }
        );
        return {
            processed: false,
            reason: "transaction_not_found_or_mismatch",
        };
    }

    if (event.type === "checkout.session.completed") {
        if (session.status !== "complete") {
            return { processed: false, reason: "session_not_complete" };
        }

        if (session.payment_status !== "paid") {
            return { processed: false, reason: "payment_not_paid_yet" };
        }

        return processPaymentSuccess(transaction, session);
    }

    if (event.type === "checkout.session.async_payment_succeeded") {
        if (session.status !== "complete") {
            return { processed: false, reason: "session_not_complete" };
        }

        if (session.payment_status !== "paid") {
            return { processed: false, reason: "payment_not_confirmed" };
        }

        return processPaymentSuccess(transaction, session);
    }

    if (event.type === "checkout.session.expired") {
        if (session.status !== "expired") {
            return { processed: false, reason: "session_not_expired" };
        }

        return processPaymentFailure(
            transaction,
            session,
            "CHECKOUT_EXPIRED"
        );
    }

    return processPaymentFailure(
        transaction,
        session,
        "ASYNC_PAYMENT_FAILED"
    );
}

export function verifyStripeWebhookEvent(
    payload: Buffer,
    signature: string
): Stripe.Event {
    const webhookSecret = getStripeWebhookSecret();
    const stripe = getStripeClient();

    return stripe.webhooks.constructEvent(
        payload,
        signature,
        webhookSecret
    );
}
