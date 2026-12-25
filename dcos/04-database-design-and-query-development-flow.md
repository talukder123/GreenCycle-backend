# 04 — Database Design & Query Development Flow

**Database:** MongoDB Atlas  
**Driver decision:** native MongoDB Node.js driver, not Mongoose.  
**Data design principle:** embed data that belongs to one request snapshot; reference independently managed users, categories, areas and transactions.

## 1. Collection overview

Recommended collections:

| Collection | Purpose |
|---|---|
| `user` | Better Auth user records plus trusted `role`, `isBlocked` and profile fields |
| `session` | Better Auth sessions if required by configured auth adapter |
| `account` | Better Auth OAuth/account records if required |
| `verification` | Better Auth verification records if required |
| `categories` | Admin-managed waste categories and current price/kg |
| `areas` | Admin-managed collection areas |
| `requests` | Customer collection request, category snapshots, pickup details and lifecycle |
| `transactions` | Payment attempts and verified payment records |
| `notifications` | User-scoped in-app notifications |
| `recyclingCenters` | Optional reference records if recycling-centre performance is tracked; not external integration |

Better Auth collection/table names must match the adapter's configured schema. Do not create parallel user/auth collections that conflict with Better Auth.

## 2. Common conventions

- Use MongoDB `ObjectId` for application-owned document IDs unless the auth adapter requires another ID type.
- Keep one consistent type for `customerId`, `assignedOperatorId` and references.
- Store dates as BSON Date in UTC.
- Store money in integer minor units (e.g. paisa for BDT) plus currency code; avoid floating-point money.
- Store weights in a documented unit, preferably kg as decimal with controlled precision.
- Add `createdAt` and `updatedAt` to mutable documents.
- Use enums/constants in code for role and status values.
- Never store secrets or raw payment credentials in business documents.

## 3. Suggested document shapes

### 3.1 `user` (Better Auth user record + application fields)

```js
{
  _id: "auth-adapter-user-id",
  name: "Example Customer",
  email: "customer@example.com",
  emailVerified: false,
  image: null,
  role: "customer",       // customer | operator | admin
  phone: "01XXXXXXXXX",
  isBlocked: false,
  createdAt: new Date(),
  updatedAt: new Date()
}
```

Better Auth may use different required fields or ID types. Preserve its schema and add only supported custom fields. Never let public sign-up set `role`.

### 3.2 `categories`

```js
{
  _id: ObjectId,
  name: "Plastic",
  slug: "plastic",
  description: "Accepted plastic waste details",
  examples: ["PET bottles", "clean containers"],
  imageUrl: "https://...",
  pricePerKgMinor: 2500,
  currency: "BDT",
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date()
}
```

Category image is required. Price must be a non-negative/positive amount according to business policy. Validate category uniqueness (name/slug).

### 3.3 `areas`

```js
{
  _id: ObjectId,
  name: "Chandpur Sadar",
  city: "Chandpur",
  description: "Service coverage description",
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date()
}
```

Only active areas are offered during Customer request creation.

### 3.4 `requests` (implemented)

```js
{
  _id: ObjectId,
  requestNumber: "GC-2026-67ABC...",
  customerId: "auth-adapter-user-id",
  assignedOperatorId: "auth-adapter-user-id-or-null",

  items: [
    {
      categoryId: ObjectId,
      categoryNameSnapshot: "Plastic",
      pricePerKgSnapshot: 25.5,
      estimatedWeightKg: 4.5,
      actualWeightKg: null,
      recyclableWeightKg: null,
      nonRecyclableWeightKg: null,
      recyclingCentre: null,
      processingNotes: null,
      processingStatus: "PENDING"
    }
  ],

  pickup: {
    address: "Customer-provided pickup address",
    areaId: ObjectId,
    areaNameSnapshot: "Chandpur Sadar",
    preferredDate: new Date(),
    preferredTimeSlot: "10:00-12:00",
    scheduledDate: null,
    scheduledTimeSlot: null,
    instructions: ""
  },

  description: "",
  wasteImageUrl: null,
  collectionProofImageUrl: null,
  collectionNotes: null,

  estimatedFee: 114.75,
  finalFee: null,
  currency: "BDT",

  status: "REQUESTED",
  paymentStatus: "UNPAID",
  rejectionReason: null,

  collectedAt: null,
  paidAt: null,
  completedAt: null,
  cancelledAt: null,

  createdAt: new Date(),
  updatedAt: new Date()
}
```

The Categories module stores `pricePerKg` as a plain BDT number, so request snapshots use `pricePerKgSnapshot` and fee fields `estimatedFee`/`finalFee` are rounded to 2 decimals (no minor-unit conversion). `requestNumber` is generated as `GC-<year>-<uppercase ObjectId hex>` and protected by a unique index. Snapshot category name and price on request creation so later Admin price changes do not rewrite historical requests.

Request indexes created at startup by `ensureRequestIndexes()` in `requests.model.ts`: `{ requestNumber: 1 }` unique, `{ customerId: 1, createdAt: -1 }`, `{ assignedOperatorId: 1, status: 1, createdAt: -1 }`, `{ status: 1, paymentStatus: 1, createdAt: -1 }`, and `{ "pickup.areaId": 1, createdAt: -1 }`.

### 3.5 `transactions`

```js
{
  _id: ObjectId,
  requestId: ObjectId,
  requestNumber: "GC-2026-...",
  customerId: "auth-adapter-user-id",
  provider: "stripe",
  providerSessionId: "cs_test_...",     // Stripe Checkout Session id
  providerTransactionId: null,          // Stripe PaymentIntent id after verified success
  amountMinor: 11250,                   // BDT poisha = Math.round(finalFee * 100)
  currency: "BDT",
  status: "PENDING", // PENDING | PAID | FAILED (expired/failed sessions use FAILED + failureReason)
  failureReason: null, // e.g. CHECKOUT_EXPIRED | ASYNC_PAYMENT_FAILED | DUPLICATE_PAYMENT
  idempotencyKey: "unique-server-generated-key",
  checkoutUrl: null, // safe Stripe-hosted Checkout URL while session is open
  expiresAt: null,
  verifiedAt: null,
  providerPayloadSafe: null, // only { paymentStatus, sessionStatus, mode }
  createdAt: new Date(),
  updatedAt: new Date()
}
```

Stripe Checkout runs in Sandbox/Test Mode only (`greencycle sandbox`); never store Live-mode secrets or switch currency from BDT. BDT is a two-decimal currency, so Stripe API requests use integer poisha (`Math.round(finalFee * 100)`) and lowercase `currency: "bdt"`, while project records keep `currency: "BDT"`. Store only safe, necessary provider metadata. Do not store card details, raw webhook bodies, or secrets. Webhook signature verification uses the environment-specific `STRIPE_WEBHOOK_SECRET` (local Stripe CLI secret locally vs deployed Dashboard endpoint secret after deployment); see `dcos/02-api-development-and-route-handling.md` section 8.

### 3.6 `notifications`

```js
{
  _id: ObjectId,
  userId: "auth-adapter-user-id",
  type: "REQUEST_APPROVED",
  title: "Request approved",
  message: "Your collection request has been approved.",
  relatedRequestId: ObjectId,
  isRead: false,
  createdAt: new Date()
}
```

### 3.7 Optional `recyclingCenters`

Use only if the project records centre names/locations and needs centre performance aggregation. The assignment's aggregation challenge mentions recycling-centre performance, but does not require an external recycling-centre integration. A simple internal reference field/collection is enough if the workflow records it.

## 4. Request and payment statuses

Request status values:

`REQUESTED`, `APPROVED`, `REJECTED`, `SCHEDULED`, `COLLECTED`, `AWAITING_PAYMENT`, `PAID`, `COMPLETED`, `CANCELLED`.

Payment status values:

`UNPAID`, `PENDING`, `PAID`, `FAILED`.

Per-category recycling processing status:

`PENDING`, `PROCESSED`.

Do not combine request and payment status into one field.

## 5. Index plan

Create indexes according to actual query patterns:

```js
await db.collection("user").createIndex({ email: 1 }, { unique: true });

await db.collection("categories").createIndex({ slug: 1 }, { unique: true });
await db.collection("categories").createIndex({ isActive: 1, name: 1 });

await db.collection("areas").createIndex({ isActive: 1, name: 1 });

await db.collection("requests").createIndex({ requestNumber: 1 }, { unique: true });
await db.collection("requests").createIndex({ customerId: 1, createdAt: -1 });
await db.collection("requests").createIndex({ assignedOperatorId: 1, status: 1, createdAt: -1 });
await db.collection("requests").createIndex({ status: 1, paymentStatus: 1, createdAt: -1 });
await db.collection("requests").createIndex({ "pickup.areaId": 1, createdAt: -1 });

await db.collection("transactions").createIndex({ requestId: 1, createdAt: -1 });
await db.collection("transactions").createIndex({ providerSessionId: 1 }, { unique: true, partialFilterExpression: { providerSessionId: { $type: "string" } } });
await db.collection("transactions").createIndex({ providerTransactionId: 1 }, { unique: true, partialFilterExpression: { providerTransactionId: { $type: "string" } } });
await db.collection("transactions").createIndex({ idempotencyKey: 1 }, { unique: true });
await db.collection("transactions").createIndex({ requestId: 1 }, { unique: true, partialFilterExpression: { status: "PAID" } }); // one verified paid payment per request

await db.collection("notifications").createIndex({ userId: 1, isRead: 1, createdAt: -1 });
```

Avoid blindly adding every possible index. Check query plans and write cost. Better Auth may already create its own indexes; coordinate with its adapter.

## 6. Query development flow

For every endpoint:

1. **Define use case:** who calls it, what data they may access, and what state transition is expected.
2. **Define input contract:** path params, query filters and body schema.
3. **Define authorization scope:** role plus ownership/assignment constraints.
4. **Define query filter:** include authenticated user ID where applicable.
5. **Define projection:** return only necessary fields.
6. **Choose operation:** `findOne`, `find`, `insertOne`, `updateOne`, `findOneAndUpdate`, `aggregate`, or transaction.
7. **Add indexes:** based on filter/sort pattern.
8. **Handle concurrency:** use conditional updates and transactions for multi-document critical operations.
9. **Map result:** safe DTO/response; never expose private fields.
10. **Test:** success, invalid input, wrong role, wrong owner, stale status, duplicate request/payment and empty result.

## 7. Native MongoDB driver examples

### Read only active categories

```js
const categories = await db.collection("categories")
  .find(
    { isActive: true },
    {
      projection: {
        name: 1,
        slug: 1,
        description: 1,
        examples: 1,
        imageUrl: 1,
        pricePerKgMinor: 1,
        currency: 1
      }
    }
  )
  .sort({ name: 1 })
  .toArray();
```

### Current user's safe profile (implemented)

Users are stored in the Better Auth `user` collection. The backend resolves users by the adapter ID (`_id` as ObjectId, with a fallback for a string `id` field) and projects only safe profile fields. Never return the full document.

```js
const USER_PROFILE_PROJECTION = {
  _id: 1,
  id: 1,
  name: 1,
  email: 1,
  phone: 1,
  image: 1,
  role: 1,
  emailVerified: 1,
  createdAt: 1,
  updatedAt: 1
};

const profile = await db.collection("user").findOne(
  { $or: [{ _id: new ObjectId(req.user.id) }, { id: req.user.id }] },
  { projection: USER_PROFILE_PROJECTION }
);
```

Admin `GET /users/:userId` uses the same safe projection after validating the 24-hex ObjectId parameter.

### Update own editable profile (implemented)

`PATCH /users/me` always scopes the update to the authenticated user and whitelists only `name`, `phone` and `image`. Protected fields such as `role`, `email`, `emailVerified`, `password`, IDs and timestamps are rejected. Apply `updatedAt` explicitly because the update bypasses the Better Auth API layer:

```js
const updated = await db.collection("user").findOneAndUpdate(
  { $or: [{ _id: new ObjectId(req.user.id) }, { id: req.user.id }] },
  {
    $set: {
      name,
      phone,
      image,
      updatedAt: new Date()
    }
  },
  {
    returnDocument: "after",
    projection: USER_PROFILE_PROJECTION
  }
);
```

Do not modify Better Auth `session`, `account` or `verification` collections from the Users module. Never return password hashes, tokens or other auth records.

### Operator management (implemented)

Operators are Better Auth user records in the `user` collection with `role: "operator"`. Do not create a separate `operators` collection. Every Operator read/update query is scoped by role so Admin and Customer records cannot be modified accidentally:

```js
// List Operators
await db.collection("user")
  .find({ role: "operator" }, { projection: OPERATOR_PROFILE_PROJECTION })
  .sort({ createdAt: -1 })
  .toArray();

// Read/update one Operator (never match Admin/Customer records)
const filter = {
  $and: [
    { $or: [{ _id: new ObjectId(operatorId) }, { id: operatorId }] },
    { role: "operator" }
  ]
};

await db.collection("user").findOneAndUpdate(
  filter,
  {
    $set: {
      name,
      phone,
      image,
      isBlocked,
      updatedAt: new Date()
    }
  },
  { returnDocument: "after", projection: OPERATOR_PROFILE_PROJECTION }
);
```

`OPERATOR_PROFILE_PROJECTION` includes only safe fields: `_id`, `id`, `name`, `email`, `phone`, `image`, `role`, `emailVerified`, `isBlocked`, `createdAt`, `updatedAt`. Never return `account` password hashes, `session` tokens or the full user document.

#### Operator creation and role assignment
- Backend validates name, email, phone and temporary password and rejects any client-supplied `role`.
- Email uniqueness is checked case-insensitively against `user`.
- Account creation is performed by the existing Better Auth server endpoint `${BETTER_AUTH_URL}/api/auth/sign-up/email`. Better Auth creates the `user` record and credential `account` (hashed password) itself; the backend never hashes passwords or writes the `account`/`session` collections directly.
- Because the Admin plugin is not enabled in the existing Better Auth configuration, the backend performs a trusted server-side promotion: it updates the newly created `user` document with `{ role: "operator", updatedAt: new Date() }`.
- Better Auth's auto-created sign-up session is best-effort revoked through `/api/auth/sign-out`; session tokens are never logged or returned.
- `isBlocked` is the existing documented status field on the user record. It defaults to absent/false. Setting `isBlocked: true` deactivates an Operator; `auth.middleware.ts` rejects blocked accounts with `401 Account is unavailable.`. Deactivate rather than delete Operators with historical assignments.

### Customer's own requests (ownership in query)

```js
const filter = { customerId: req.user.id };

const [items, totalItems] = await Promise.all([
  db.collection("requests")
    .find(filter)
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .toArray(),
  db.collection("requests").countDocuments(filter)
]);
```

### Operator's assigned requests

```js
const filter = {
  assignedOperatorId: req.user.id,
  ...(status ? { status } : {})
};

const items = await db.collection("requests")
  .find(filter)
  .sort({ createdAt: -1 })
  .skip((page - 1) * limit)
  .limit(limit)
  .toArray();
```

### Conditional state transition

Use a conditional update so two concurrent requests cannot both advance the same request:

```js
const result = await db.collection("requests").updateOne(
  {
    _id: requestId,
    assignedOperatorId: req.user.id,
    status: "APPROVED"
  },
  {
    $set: {
      status: "SCHEDULED",
      "pickup.scheduledDate": scheduledDate,
      "pickup.scheduledTimeSlot": timeSlot,
      updatedAt: new Date()
    }
  }
);

if (result.modifiedCount !== 1) {
  throw new Error("Request is not eligible for scheduling");
}
```

In production, map this to a typed application error and return `409` for stale/invalid state.

### Request module implementation notes

- Ownership is enforced in every query: Customer filters include `customerId: req.user.id`; Operator filters include `assignedOperatorId: req.user.id`; Admin is unscoped. Non-owned/non-assigned IDs return `404` from scoped queries.
- Creation validates active categories/area through their collections, snapshots `categoryNameSnapshot`/`pricePerKgSnapshot`/`areaNameSnapshot`, and computes `estimatedFee = Σ(estimatedWeightKg × category.pricePerKg)` on the server.
- Collection uses one atomic conditional `findOneAndUpdate` matching `{ _id, assignedOperatorId, status: "SCHEDULED" }`, writes actual weights, `collectedAt`, proof/notes and backend-computed `finalFee = Σ(actualWeightKg × pricePerKgSnapshot)`, and sets status `AWAITING_PAYMENT`. A repeated submission cannot match the filter and returns `409`.
- Approval/rejection/scheduling/cancellation/assignment all use conditional updates against the observed current status. `canTransitionRequestStatus()` in `requests.model.ts` is the single source of truth for allowed transitions.
- Admin Operator assignment checks the `user` collection for `role: "operator"` and `isBlocked !== true`; only `APPROVED`/`SCHEDULED` requests can receive/replace an Operator.
- Payments owns `paymentStatus`/`paidAt` transitions; the Requests module initializes `paymentStatus: "UNPAID"`, `processingStatus: "PENDING"` and leaves recycling fields `null`. Recycling records are managed by the Recycling module against the same `requests` collection.

### Recycling module implementation notes (implemented)

- Reuses the existing `requests` collection; no separate recyclers/recycling collection or new indexes are added (existing `assignedOperatorId + status + createdAt` index covers assigned work queries).
- Eligibility gate: assigned Operator (`assignedOperatorId`), `status: "PAID"`, and `paymentStatus: "PAID"`. `GET` may also read `COMPLETED` requests with `paymentStatus: "PAID"`. The module never writes `paymentStatus` or `paidAt`.
- `PUT /api/recycling/:requestId` validates each submitted category against the request item's `actualWeightKg`, normalizes weights to 3 decimals, and compares integer thousandth-kg units so `recyclable + nonRecyclable === actualWeight`. It writes only the submitted items' `recyclableWeightKg`, `nonRecyclableWeightKg`, `recyclingCentre`, `processingNotes`, and `processingStatus: "PROCESSED"` using positional array filters; `actualWeightKg` and category snapshots remain untouched.
- Concurrent/duplicate processing is blocked by a conditional update requiring `status: "PAID"`, `paymentStatus: "PAID"`, assignment, and each submitted item not already `PROCESSED`. Already-processed categories are rejected and concurrent changes return `409`.
- `PATCH /api/recycling/:requestId/complete` revalidates all items are `PROCESSED` with balanced weights, then conditionally updates `status: "PAID" → "COMPLETED"` with `paymentStatus: "PAID"` and all-items-processed guards, setting `completedAt` and `updatedAt`. It cannot mark `PAID` or bypass payment.

## 8. Aggregation pipelines required by the assignment

All dashboard figures must be calculated from actual database records.

### Total collected waste by category

Unwind `items`, match collected-or-later records with actual weights, group by category snapshot:

```js
[
  { $match: { status: { $in: ["COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED"] } } },
  { $unwind: "$items" },
  { $match: { "items.actualWeightKg": { $ne: null } } },
  {
    $group: {
      _id: "$items.categoryNameSnapshot",
      totalWeightKg: { $sum: "$items.actualWeightKg" }
    }
  },
  { $sort: { totalWeightKg: -1 } }
]
```

### Recyclable and non-recyclable totals

```js
[
  { $unwind: "$items" },
  {
    $group: {
      _id: null,
      recyclableKg: { $sum: { $ifNull: ["$items.recyclableWeightKg", 0] } },
      nonRecyclableKg: { $sum: { $ifNull: ["$items.nonRecyclableWeightKg", 0] } }
    }
  }
]
```

### Monthly waste collection

```js
[
  { $match: { collectedAt: { $type: "date" } } },
  {
    $group: {
      _id: {
        year: { $year: "$collectedAt" },
        month: { $month: "$collectedAt" }
      },
      totalWeightKg: { $sum: { $sum: "$items.actualWeightKg" } },
      requestCount: { $sum: 1 }
    }
  },
  { $sort: { "_id.year": 1, "_id.month": 1 } }
]
```

For the nested item total, a safer implementation is `$unwind: "$items"` before `$group`, then group by month and sum `items.actualWeightKg`. Apply a defined timezone when grouping dates.

### Monthly revenue

Use only verified PAID transactions:

```js
[
  { $match: { status: "PAID", verifiedAt: { $type: "date" } } },
  {
    $group: {
      _id: {
        year: { $year: "$verifiedAt" },
        month: { $month: "$verifiedAt" }
      },
      revenueMinor: { $sum: "$amountMinor" },
      paidTransactions: { $sum: 1 }
    }
  },
  { $sort: { "_id.year": 1, "_id.month": 1 } }
]
```

### Area-wise collection

Join or snapshot area name; group requests by pickup area and sum actual category weights. Use `$unwind: "$items"` before summing weights.

### Request status distribution

```js
[
  { $group: { _id: "$status", count: { $sum: 1 } } },
  { $sort: { count: -1 } }
]
```

### Recycling-centre performance

If a centre ID/name is recorded in recycling data, group processed weights and request counts by that centre. If the project does not record a centre, do not fabricate performance figures; either add the minimal internal centre reference field or report that this metric has no source data.

## 9. Transaction and consistency guidance

Use MongoDB transactions when an operation must update multiple documents atomically, and ensure Atlas deployment supports transactions. Examples:
- Payment verified: update transaction and request payment/request statuses, plus create notification.
- Request approval/assignment: update request and create notification.
- Completion: update request and create notification.

Use conditional updates/idempotency keys to prevent repeated webhook events or concurrent workflow transitions. If a transaction is not available, design retry-safe operations with unique keys and compensating logic.

## 10. Data integrity checklist

- [ ] IDs and reference types are consistent.
- [ ] Category and area references are validated as active on request creation.
- [ ] Request stores category name and price snapshots.
- [ ] Actual weight is recorded by assigned Operator only.
- [ ] Final fee is calculated server-side.
- [ ] Payment transaction is verified before marking paid.
- [ ] Duplicate payment/webhook processing is prevented.
- [ ] Recycling weights reconcile with actual weight.
- [ ] Notifications are scoped to correct user.
- [ ] Indexes cover important list and lookup queries.
- [ ] Aggregations use actual records and correct date/timezone handling.
