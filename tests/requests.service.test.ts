import test from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import type { RequestDocument, RequestItem } from "../src/modules/requests/requests.model.js";

process.env.MONGODB_URI =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
process.env.DB_NAME = process.env.DB_NAME || "GreenCycle";

const { recordCollection } = await import(
    "../src/modules/requests/requests.service.js"
);
const { requests } = await import(
    "../src/modules/requests/requests.model.js"
);
const { notifications } = await import(
    "../src/modules/notifications/notifications.model.js"
);

type FilterRecord = Record<string, unknown>;
type UpdateRecord = Record<string, unknown>;

type UpdateCall = {
    filter: FilterRecord;
    update: UpdateRecord;
};

type NotificationWrite = {
    filter: FilterRecord;
    update: UpdateRecord;
};

function createItem(
    categoryId: ObjectId,
    pricePerKgSnapshot: number,
    estimatedWeightKg: number
): RequestItem {
    return {
        categoryId,
        categoryNameSnapshot: `Category ${pricePerKgSnapshot}`,
        pricePerKgSnapshot,
        estimatedWeightKg,
        actualWeightKg: null,
        recyclableWeightKg: null,
        nonRecyclableWeightKg: null,
        recyclingCenterId: null,
        recyclingCentre: null,
        processingNotes: null,
        processingStatus: "PENDING",
    };
}

function createRequestDocument(
    overrides: Partial<RequestDocument> = {}
): RequestDocument {
    const now = new Date("2026-02-01T00:00:00.000Z");
    const areaId = new ObjectId();
    const categoryIdA = new ObjectId();
    const categoryIdB = new ObjectId();

    return {
        _id: new ObjectId(),
        requestNumber: "GC-2026-COLLECTION-TEST",
        customerId: "customer-1",
        assignedOperatorId: "operator-1",
        items: [
            createItem(categoryIdA, 10, 2),
            createItem(categoryIdB, 20, 3),
        ],
        pickup: {
            address: "Test pickup address",
            areaId,
            areaNameSnapshot: "Test Area",
            preferredDate: new Date("2026-03-01T00:00:00.000Z"),
            preferredTimeSlot: "10:00-12:00",
            scheduledDate: new Date("2026-03-02T00:00:00.000Z"),
            scheduledTimeSlot: "10:00-12:00",
            instructions: "",
        },
        description: "",
        wasteImageUrl: null,
        collectionProofImageUrl: null,
        collectionNotes: null,
        estimatedFee: 80,
        finalFee: null,
        currency: "BDT",
        status: "SCHEDULED",
        paymentStatus: "UNPAID",
        rejectionReason: null,
        collectedAt: null,
        paidAt: null,
        completedAt: null,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
        ...overrides,
    };
}

function cloneRequest(request: RequestDocument): RequestDocument {
    return {
        ...request,
        items: request.items.map((item) => ({ ...item })),
        pickup: { ...request.pickup },
    };
}

function matchesFilter(
    request: RequestDocument,
    filter: FilterRecord
): boolean {
    return Object.entries(filter).every(([key, value]) => {
        if (key === "_id") {
            return value instanceof ObjectId && request._id.equals(value);
        }

        if (key === "assignedOperatorId") {
            return request.assignedOperatorId === value;
        }

        if (key === "status") {
            return request.status === value;
        }

        return false;
    });
}

function applyUpdate(
    request: RequestDocument,
    update: UpdateRecord
): RequestDocument {
    const set = update.$set;

    if (!set || typeof set !== "object" || Array.isArray(set)) {
        return cloneRequest(request);
    }

    const next = cloneRequest(request);
    const target = next as unknown as Record<string, unknown>;

    for (const [key, value] of Object.entries(set)) {
        target[key] = value;
    }

    return next;
}

function overrideProperty(
    target: object,
    key: string,
    value: unknown
): () => void {
    const previousDescriptor = Object.getOwnPropertyDescriptor(target, key);

    Object.defineProperty(target, key, {
        value,
        configurable: true,
        writable: true,
    });

    return () => {
        if (previousDescriptor) {
            Object.defineProperty(target, key, previousDescriptor);
        } else {
            Reflect.deleteProperty(target, key);
        }
    };
}

function createHarness(
    initialRequest: RequestDocument,
    options: { notificationFailure?: boolean } = {}
) {
    let currentRequest = cloneRequest(initialRequest);
    let failedUpdatesRemaining = 0;
    let conflictUpdatesRemaining = 0;
    let updateAttempts = 0;
    let notificationAttempts = 0;
    const updateCalls: UpdateCall[] = [];
    const notificationWrites: NotificationWrite[] = [];
    const restores: (() => void)[] = [];

    restores.push(
        overrideProperty(
            requests,
            "findOne",
            async (filter: FilterRecord) =>
                matchesFilter(currentRequest, filter)
                    ? cloneRequest(currentRequest)
                    : null
        )
    );

    restores.push(
        overrideProperty(
            requests,
            "findOneAndUpdate",
            async (
                filter: FilterRecord,
                update: UpdateRecord
            ): Promise<RequestDocument | null> => {
                updateAttempts += 1;
                updateCalls.push({
                    filter: { ...filter },
                    update,
                });

                if (failedUpdatesRemaining > 0) {
                    failedUpdatesRemaining -= 1;
                    throw new Error("Simulated database update failure");
                }

                if (conflictUpdatesRemaining > 0) {
                    conflictUpdatesRemaining -= 1;
                    return null;
                }

                if (!matchesFilter(currentRequest, filter)) {
                    return null;
                }

                currentRequest = applyUpdate(currentRequest, update);
                return cloneRequest(currentRequest);
            }
        )
    );

    restores.push(
        overrideProperty(notifications, "findOne", async () => null)
    );

    restores.push(
        overrideProperty(
            notifications,
            "updateOne",
            async (
                filter: FilterRecord,
                update: UpdateRecord
            ) => {
                notificationAttempts += 1;

                if (options.notificationFailure) {
                    throw new Error("Simulated notification failure");
                }

                notificationWrites.push({ filter, update });
                return {
                    acknowledged: true,
                    matchedCount: 0,
                    modifiedCount: 0,
                    upsertedCount: 1,
                };
            }
        )
    );

    return {
        getRequest: () => cloneRequest(currentRequest),
        getUpdateAttempts: () => updateAttempts,
        getUpdateCalls: () => updateCalls,
        getNotificationAttempts: () => notificationAttempts,
        getNotificationWrites: () => notificationWrites,
        failNextUpdate: () => {
            failedUpdatesRemaining += 1;
        },
        conflictNextUpdate: () => {
            conflictUpdatesRemaining += 1;
        },
        restore: () => {
            for (const restore of restores.reverse()) {
                restore();
            }
        },
    };
}

function buildCollectionInput(request: RequestDocument) {
    return {
        items: request.items.map((item, index) => ({
            categoryId: item.categoryId.toHexString(),
            actualWeightKg: index === 0 ? 1.234 : 2.5,
        })),
        collectionProofImageUrl: null,
        collectionNotes: "Collected in good condition",
        collectedAt: "2026-03-02",
    };
}

test("recordCollection persists weights, finalFee and AWAITING_PAYMENT in one atomic update", async () => {
    const initial = createRequestDocument();
    const harness = createHarness(initial);

    try {
        const input = buildCollectionInput(initial);
        const result = await recordCollection(
            initial._id.toHexString(),
            "operator-1",
            input
        );

        assert.equal(harness.getUpdateAttempts(), 1);
        const [call] = harness.getUpdateCalls();
        assert.ok(call);
        assert.deepEqual(call.filter, {
            _id: initial._id,
            assignedOperatorId: "operator-1",
            status: "SCHEDULED",
        });

        const set = call.update.$set as Record<string, unknown>;
        assert.equal(set.status, "AWAITING_PAYMENT");
        assert.equal(set.finalFee, 62.34);
        assert.equal(set.collectionNotes, "Collected in good condition");
        assert.ok(set.collectedAt instanceof Date);
        assert.ok(Array.isArray(set.items));

        const updatedItems = set.items as RequestItem[];
        assert.equal(updatedItems[0]?.actualWeightKg, 1.234);
        assert.equal(updatedItems[1]?.actualWeightKg, 2.5);
        assert.equal(updatedItems[0]?.pricePerKgSnapshot, 10);
        assert.equal(updatedItems[1]?.pricePerKgSnapshot, 20);

        assert.equal(result.status, "AWAITING_PAYMENT");
        assert.equal(result.finalFee, 62.34);
        assert.equal(result.items[0]?.actualWeightKg, 1.234);
        assert.equal(result.items[1]?.actualWeightKg, 2.5);
        assert.equal(result.collectionNotes, "Collected in good condition");

        assert.equal(harness.getNotificationAttempts(), 1);
        const [notificationWrite] =
            harness.getNotificationWrites();
        assert.ok(notificationWrite);
        const notificationDoc = (
            notificationWrite.update.$setOnInsert as Record<
                string,
                unknown
            >
        );
        assert.equal(notificationDoc.type, "WASTE_COLLECTED");
        assert.equal(notificationDoc.userId, "customer-1");
    } finally {
        harness.restore();
    }
});

test("database update failure leaves no partial COLLECTED state and retry succeeds", async () => {
    const initial = createRequestDocument();
    const harness = createHarness(initial);
    const input = buildCollectionInput(initial);

    try {
        harness.failNextUpdate();

        await assert.rejects(
            () =>
                recordCollection(
                    initial._id.toHexString(),
                    "operator-1",
                    input
                ),
            /Simulated database update failure/
        );

        const afterFailure = harness.getRequest();
        assert.equal(afterFailure.status, "SCHEDULED");
        assert.equal(afterFailure.finalFee, null);
        assert.equal(afterFailure.collectedAt, null);
        assert.equal(
            afterFailure.items.every(
                (item) => item.actualWeightKg === null
            ),
            true
        );
        assert.equal(harness.getUpdateAttempts(), 1);
        assert.equal(harness.getNotificationAttempts(), 0);

        const retried = await recordCollection(
            initial._id.toHexString(),
            "operator-1",
            input
        );

        assert.equal(harness.getUpdateAttempts(), 2);
        assert.equal(retried.status, "AWAITING_PAYMENT");
        assert.equal(retried.finalFee, 62.34);
        assert.equal(retried.items[0]?.actualWeightKg, 1.234);
        assert.equal(retried.items[1]?.actualWeightKg, 2.5);
        assert.equal(harness.getNotificationAttempts(), 1);
    } finally {
        harness.restore();
    }
});

test("conditional update conflict returns retryable conflict without mutating state", async () => {
    const initial = createRequestDocument();
    const harness = createHarness(initial);
    const input = buildCollectionInput(initial);

    try {
        harness.conflictNextUpdate();

        await assert.rejects(
            () =>
                recordCollection(
                    initial._id.toHexString(),
                    "operator-1",
                    input
                ),
            /Request status changed\. Please try again\./
        );

        const afterConflict = harness.getRequest();
        assert.equal(afterConflict.status, "SCHEDULED");
        assert.equal(afterConflict.finalFee, null);
        assert.equal(afterConflict.items[0]?.actualWeightKg, null);

        const retried = await recordCollection(
            initial._id.toHexString(),
            "operator-1",
            input
        );

        assert.equal(retried.status, "AWAITING_PAYMENT");
        assert.equal(retried.finalFee, 62.34);
        assert.equal(harness.getUpdateAttempts(), 2);
    } finally {
        harness.restore();
    }
});

test("notification failure after finalization still returns success", async () => {
    const initial = createRequestDocument();
    const harness = createHarness(initial, {
        notificationFailure: true,
    });
    const input = buildCollectionInput(initial);

    try {
        const result = await recordCollection(
            initial._id.toHexString(),
            "operator-1",
            input
        );

        assert.equal(result.status, "AWAITING_PAYMENT");
        assert.equal(result.finalFee, 62.34);
        assert.equal(result.items[0]?.actualWeightKg, 1.234);
        assert.equal(result.items[1]?.actualWeightKg, 2.5);
        assert.equal(harness.getRequest().status, "AWAITING_PAYMENT");
        assert.equal(harness.getRequest().finalFee, 62.34);
        assert.equal(harness.getNotificationAttempts(), 3);
    } finally {
        harness.restore();
    }
});

test("existing ownership, status and weight validations are preserved", async () => {
    const initial = createRequestDocument();
    const harness = createHarness(initial);
    const validInput = buildCollectionInput(initial);

    try {
        await assert.rejects(
            () =>
                recordCollection(
                    initial._id.toHexString(),
                    "operator-2",
                    validInput
                ),
            /Request not found/
        );
        assert.equal(harness.getUpdateAttempts(), 0);

        await assert.rejects(
            () =>
                recordCollection(
                    initial._id.toHexString(),
                    "operator-1",
                    {
                        ...validInput,
                        items: [
                            validInput.items[0]!,
                            {
                                ...validInput.items[1]!,
                                actualWeightKg: 0,
                            },
                        ],
                    }
                ),
            /Actual weight must be a positive number/
        );
        assert.equal(harness.getUpdateAttempts(), 0);

        await assert.rejects(
            () =>
                recordCollection(
                    initial._id.toHexString(),
                    "operator-1",
                    {
                        ...validInput,
                        items: [validInput.items[0]!],
                    }
                ),
            /Actual weights must be provided for every request category/
        );
        assert.equal(harness.getUpdateAttempts(), 0);
    } finally {
        harness.restore();
    }

    const approvedHarness = createHarness(
        createRequestDocument({ status: "APPROVED" })
    );

    try {
        const approved = approvedHarness.getRequest();

        await assert.rejects(
            () =>
                recordCollection(
                    approved._id.toHexString(),
                    "operator-1",
                    buildCollectionInput(approved)
                ),
            /Request is not eligible for collection/
        );
        assert.equal(approvedHarness.getUpdateAttempts(), 0);
    } finally {
        approvedHarness.restore();
    }
});
