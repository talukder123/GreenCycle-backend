# 02 — API Development & Route Handling

**Base URL (local):** `http://localhost:5000/api`  
**Frontend:** Next.js App Router  
**Authentication:** Better Auth issues the JWT; Express verifies it.  
**Important:** Better Auth's own auth endpoints are not reimplemented as duplicate Express login/register endpoints.

## 1. API conventions

- Use REST resources and predictable HTTP methods.
- Private requests send `Authorization: Bearer <JWT>`.
- Use JSON for ordinary payloads; use a controlled upload route or signed direct-upload flow for images.
- Use `:id` as a path placeholder, not a literal value.
- Validate params, query and body before controller execution.
- Use server-side pagination/filtering/sorting for Admin and Operator lists.
- Never accept `role`, `customerId`, `assignedOperatorId`, `finalFee`, `paymentStatus=PAID` or privileged status values from untrusted clients without server-side derivation/authorization.
- Keep request status and payment status separate.
- Use one standard response envelope.

## 2. Route mounting

Example `application/routes.js`:

```js
import { Router } from "express";
import categoryRoutes from "../modules/categories/category.routes.js";
import areaRoutes from "../modules/areas/area.routes.js";
import requestRoutes from "../modules/requests/request.routes.js";
import operatorRoutes from "../modules/operators/operator.routes.js";
import paymentRoutes from "../modules/payments/payment.routes.js";
import recyclingRoutes from "../modules/recycling/recycling.routes.js";
import notificationRoutes from "../modules/notifications/notification.routes.js";
import dashboardRoutes from "../modules/dashboard/dashboard.routes.js";
import aiRoutes from "../modules/ai/ai.routes.js";
import uploadRoutes from "../modules/uploads/upload.routes.js";
import userRoutes from "../modules/users/user.routes.js";

const router = Router();

router.use("/users", userRoutes);
router.use("/categories", categoryRoutes);
router.use("/areas", areaRoutes);
router.use("/requests", requestRoutes);
router.use("/operators", operatorRoutes);
router.use("/payments", paymentRoutes);
router.use("/recycling", recyclingRoutes);
router.use("/notifications", notificationRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/ai", aiRoutes);
router.use("/uploads", uploadRoutes);

export default router;
```

Mount in `app.js`:

```js
app.use("/api", apiRoutes);
app.use(notFoundMiddleware);
app.use(errorHandler);
```

The route module should be the only place that connects a URL/method to its middleware/controller chain.

## 3. Proposed API endpoint catalogue

The assignment specifies functional requirements, not every exact URL. The following is a consistent implementation contract. Keep frontend calls aligned with the final backend route names.

### 3.1 User profile (implemented in `src/modules/users/`)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/users/me` | Authenticated (any role) | Return current user's safe profile and role |
| PATCH | `/users/me` | Authenticated (any role) | Update own editable profile |
| GET | `/users/:userId` | Admin only | Read safe user details |

Better Auth handles sign-up, sign-in, Google OAuth, sign-out and JWT/session issuance. The Users module reads and updates the existing Better Auth `user` collection through the native MongoDB driver and does not create a separate auth system.

#### `GET /users/me`
- Requires `Authorization: Bearer <JWT>` (`authenticate`).
- Looks up the user from the verified `req.user.id` and returns only safe profile fields from the `user` collection.
- Success response `200`:
```json
{
  "success": true,
  "message": "Profile retrieved successfully",
  "data": {
    "id": "auth-adapter-user-id",
    "name": "Example Customer",
    "email": "customer@example.com",
    "phone": "+8801799009900",
    "image": null,
    "role": "customer",
    "emailVerified": false,
    "createdAt": "2026-01-01T00:00:00.000Z",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  }
}
```

#### `PATCH /users/me`
- Requires `Authorization: Bearer <JWT>` (`authenticate`). Always targets the authenticated user; a user cannot update another user's profile.
- Editable request body fields (all optional, at least one required):
```json
{
  "name": "Example Customer",
  "phone": "+8801799009900",
  "image": "https://example.com/avatar.jpg"
}
```
- `name`: 2-100 characters after trimming.
- `phone`: 10-15 digits, allowing spaces, dashes, parentheses and a leading `+`.
- `image`: `http(s)` URL string or `null` to clear.
- Protected fields (`role`, `email`, `emailVerified`, `password`, `id`, `_id`, `createdAt`, `updatedAt`) are rejected with `400`; unknown fields are ignored. A body with no editable fields returns `400`.
- Updates only the whitelisted fields and sets `updatedAt`; `createdAt` and role are never changed.
- Success response `200` returns the same safe profile envelope with message `Profile updated successfully`.
- Error responses: `401` unauthenticated, `400` invalid input/protected field, `404` user not found, `500` database error.

#### `GET /users/:userId`
- Requires `Authorization: Bearer <JWT>` and role `admin` (`authenticate`, `authorize("admin")`).
- `:userId` must be a valid 24-hex MongoDB ObjectId; otherwise `400 Invalid user ID`.
- Reads the Better Auth user by ObjectId `_id` (or matching `id`) and returns the safe profile envelope with message `User retrieved successfully`.
- Error responses: `401` unauthenticated, `403` non-admin, `400` invalid user ID, `404` user not found, `500` database error.
- No password hashes, auth secrets, tokens, sessions or accounts are exposed in any response.

Operator creation and management remain in the Operators module; this module does not implement Operator CRUD.

### 3.2 Public categories and areas

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/categories` | Public | List active categories |
| GET | `/categories/:categoryId` | Public | Active category details |
| GET | `/areas` | Public | List active service areas |

### 3.3 Admin categories

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/admin/categories` | Admin | List all active/inactive categories |
| POST | `/admin/categories` | Admin | Create category; image required |
| GET | `/admin/categories/:categoryId` | Admin | Category detail |
| PATCH | `/admin/categories/:categoryId` | Admin | Update category, price or active state |
| DELETE | `/admin/categories/:categoryId` | Admin | Delete only if no historical references; otherwise deactivate |

### 3.4 Admin service areas

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/admin/areas` | Admin | List all areas |
| POST | `/admin/areas` | Admin | Create area |
| GET | `/admin/areas/:areaId` | Admin | Area details |
| PATCH | `/admin/areas/:areaId` | Admin | Update/activate/deactivate |
| DELETE | `/admin/areas/:areaId` | Admin | Delete only if unused |

### 3.5 Request management (implemented in `src/modules/requests/`)

Registered at `/api/requests`. All endpoints require `Authorization: Bearer <JWT>` via `authenticate`; roles are enforced with `authorize(...)` and ownership/assignment is enforced in the service query.

#### Customer endpoints
| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/api/requests` | Customer | Create collection request |
| GET | `/api/requests/my` | Customer | Paginated list of own requests |
| GET | `/api/requests/:id` | Owner Customer, assigned Operator or Admin | Role-safe request details |
| PATCH | `/api/requests/:id` | Owner Customer; status `REQUESTED` only | Update editable request details |
| PATCH | `/api/requests/:id/cancel` | Owner Customer; `REQUESTED`, `APPROVED` or `SCHEDULED` | Cancel before collection |

Create body:
```json
{
  "items": [
    { "categoryId": "24-hex-category-id", "estimatedWeightKg": 4.5 }
  ],
  "pickup": {
    "address": "Customer pickup address",
    "areaId": "24-hex-area-id",
    "preferredDate": "2026-12-30",
    "preferredTimeSlot": "10:00-12:00",
    "instructions": "Optional gate instructions"
  },
  "description": "Optional description",
  "wasteImageUrl": "https://... or null"
}
```
- Server validates at least one category (max 50, no duplicates), every category is active, the area exists and is active, positive estimated weights (max 10,000 kg each), a non-empty address, a valid non-past preferred date and a time slot.
- `categoryNameSnapshot`, `pricePerKgSnapshot`, `areaNameSnapshot`, `customerId`, `requestNumber`, `status` (`REQUESTED`), `paymentStatus` (`UNPAID`) and fees are assigned by the backend. Client-supplied prices/status/customer IDs are ignored.
- `PATCH /api/requests/:id` allows only `items`, `pickup` (address, areaId, preferredDate, preferredTimeSlot, instructions), `description` and `wasteImageUrl` while status is `REQUESTED`. Items/area are revalidated and `estimatedFee` is recalculated from current active category prices. Protected fields (status, customer, operator, fees, payment status, rejection, collection fields, timestamps) are rejected with `400 Protected request fields cannot be updated`.
- `PATCH /api/requests/:id/cancel` conditionally updates the owned request and sets `status: "CANCELLED"`, `cancelledAt` and `updatedAt`; it returns `409` once collection has begun or the status changed concurrently.

#### Admin endpoints
| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/requests` | Admin | Search/filter/sort/paginate all requests |
| GET | `/api/requests/:id` | Admin | Any request's full details |
| PATCH | `/api/requests/:id/status` | Admin | Approve or reject a `REQUESTED` request |
| PATCH | `/api/requests/:id/assign` | Admin | Assign/reassign an active Operator before collection |

- `PATCH /:id/status` body: `{ "status": "APPROVED", "operatorId": "optional active operator id" }` or `{ "status": "REJECTED", "rejectionReason": "mandatory reason" }`. Only `REQUESTED → APPROVED` and `REQUESTED → REJECTED` are allowed. `operatorId`/`assignedOperatorId` is validated against the `user` collection (`role: "operator"`, not `isBlocked`).
- `PATCH /:id/assign` body: `{ "operatorId": "24-hex-operator-user-id" }` (also accepts `assignedOperatorId`). Only allowed while status is `APPROVED` or `SCHEDULED`; validates the target is an active, unblocked Operator. Assigning the same Operator again is allowed; invalid/non-operator/blocked users return `400`.
- Approving without an Operator is allowed; the separate assign endpoint completes assignment before scheduling/collection.

#### Operator endpoints
| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/requests/assigned` | Operator | Paginated requests assigned to the authenticated Operator |
| GET | `/api/requests/assigned/:id` | Assigned Operator | Assigned request details |
| PATCH | `/api/requests/:id/schedule` | Assigned Operator; status `APPROVED` | Save pickup schedule; status becomes `SCHEDULED` |
| PATCH | `/api/requests/:id/collection` | Assigned Operator; status `SCHEDULED` | Record actual weights/proof/notes; calculate final fee |

- Schedule body: `{ "scheduledDate": "2026-12-31", "scheduledTimeSlot": "10:00-12:00" }`. Validates non-past date and non-empty time slot; saves `pickup.scheduledDate`, `pickup.scheduledTimeSlot`, sets `status: "SCHEDULED"` and `updatedAt`.
- Collection body: `{ "items": [{ "categoryId": "24-hex", "actualWeightKg": 4.25 }], "collectionProofImageUrl": "https://...", "collectionNotes": "...", "collectedAt": "2026-12-31" }`.
  - Every request item must appear exactly once; actual weights must be positive (max 10,000 kg each). `collectionProofImageUrl` is optional `http(s)` URL/`null`; notes optional; `collectedAt` defaults to now.
  - Backend calculates `finalFee = Σ(actualWeightKg × pricePerKgSnapshot)` rounded to 2 decimals, saves `collectedAt`, and advances the request to `AWAITING_PAYMENT` (passing through the `COLLECTED` lifecycle step once fee calculation is ready).
  - Atomic conditional update requires `assignedOperatorId === req.user.id` and current `status === "SCHEDULED"`, preventing duplicate collection submissions/weight manipulation. Repeated/stale submissions return `409`.

#### List query parameters and response
- `page` (default 1), `limit` (1-100, default 10), `status` (request status enum), `paymentStatus` (payment enum), `areaId` (ObjectId, matches `pickup.areaId`), `search` (request number, escaped regex, max 100 chars), `fromDate`/`toDate` (`createdAt` range), `sortBy` (`createdAt`, `updatedAt`, `preferredDate`), `sortOrder` (`asc`/`desc`, default `desc`).
- List response data: `{ items, page, limit, totalItems, totalPages }`. Single-resource data is the request document.

#### Fee and status rules
- Estimated fee: `Σ(estimatedWeightKg × category.pricePerKg)` at creation time, rounded to 2 decimals; category name and price are snapshotted per item so later price changes do not rewrite history.
- Final fee: `Σ(actualWeightKg × pricePerKgSnapshot)` rounded to 2 decimals; never accepted from the client.
- Request statuses and transitions (centralized in `requests.model.ts`):
  - `REQUESTED → APPROVED | REJECTED | CANCELLED`
  - `APPROVED → SCHEDULED | CANCELLED`
  - `SCHEDULED → COLLECTED | CANCELLED`
  - `COLLECTED → AWAITING_PAYMENT`
  - `AWAITING_PAYMENT → PAID`
  - `PAID → COMPLETED`
  - Terminal: `REJECTED`, `COMPLETED`, `CANCELLED`
- Payments endpoints are not implemented here; `paymentStatus` remains `UNPAID` until the Payments module confirms payment. Per-item recycling fields are initialized (`null`/`PENDING`) and are managed by the Recycling module under `/api/recycling` (section 3.8). Notifications are also left for the Notifications module.

### 3.6 Admin request management
Admin request endpoints are implemented under `/api/requests` as documented in section 3.5 (`GET /api/requests`, `GET /api/requests/:id`, `PATCH /api/requests/:id/status`, `PATCH /api/requests/:id/assign`).

### 3.7 Operator management (implemented in `src/modules/operators/`)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/operators` | Admin | List Operators (registered `user` records with role `operator`) |
| POST | `/api/operators` | Admin | Create Operator account |
| GET | `/api/operators/:id` | Admin | Operator safe profile |
| PATCH | `/api/operators/:id` | Admin | Update allowed details (`name`, `phone`, `image`, `isBlocked`) |
| PATCH | `/api/operators/:id/status` | Admin | Activate/deactivate via `{ isBlocked: boolean }` |

All endpoints require `Authorization: Bearer <JWT>` and `authenticate` + `authorize("admin")`. Customers and Operators receive `403`.

#### Operator creation flow and Better Auth integration
- Request body: `{ "name": "Operator Name", "email": "operator@example.com", "phone": "+8801799009900", "password": "TemporaryPass1" }`.
- Validate `name` (2-100 chars), unique `email` (valid, normalized lowercase), `phone` (10-15 digits with allowed separators), and temporary `password` (8-128 chars, at least one letter and one number).
- Reject any client-supplied `role` field with `400 Role cannot be supplied by the client.` Role is never accepted from the client.
- Check email uniqueness against the Better Auth `user` collection (case-insensitive) and return `409` if already in use.
- The backend does not install or reimplement auth and does not hash passwords. It calls the existing Better Auth server endpoint `${BETTER_AUTH_URL}/api/auth/sign-up/email` so Better Auth creates the `user` and credential `account` records, hashes the password and validates its configured schema.
- Because Better Auth's Admin plugin is not enabled in the existing configuration, the trusted backend then assigns the role server-side by updating the new user document in the `user` collection: `role: "operator"` and `updatedAt`. Better Auth's sign-up hook initially creates the account as `customer`; the backend promotion happens immediately after creation.
- The auto-created Better Auth session is revoked with a best-effort server-side call to the existing `/api/auth/sign-out` endpoint using the returned session cookies. Neither the session token nor any auth payload is logged or returned to the client.
- Success response `201`:
```json
{
  "success": true,
  "message": "Operator created successfully",
  "data": {
    "id": "auth-adapter-user-id",
    "name": "Operator Name",
    "email": "operator@example.com",
    "phone": "+8801799009900",
    "image": null,
    "role": "operator",
    "emailVerified": false,
    "isBlocked": false,
    "createdAt": "2026-01-01T00:00:00.000Z",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  }
}
```
- Error responses: `400` invalid input/client role, `401` unauthenticated, `403` non-admin, `409` duplicate email, `503` Better Auth service unavailable, `500` unexpected failure.

#### Retrieval and updates
- `GET /api/operators` returns safe profiles sorted by `createdAt` descending, filtered to `role: "operator"` only.
- `GET /api/operators/:id` validates a 24-hex ObjectId and only matches documents whose role is `operator`; Admin/Customer records return `404 Operator not found`.
- `GET` and update responses use the same safe profile shape shown above. Password hashes, tokens, sessions and account records are never returned.
- `PATCH /api/operators/:id` accepts any subset of `name`, `phone`, `image` (`http(s)` URL or `null`) and `isBlocked`. Protected fields (`role`, `email`, `emailVerified`, `password`, IDs, timestamps) are rejected with `400`. The update is scoped to `role: "operator"` so Admin/Customer records cannot be modified; missing or non-operator targets return `404`.
- `PATCH /api/operators/:id/status` requires `{ "isBlocked": true | false }`. `isBlocked: true` deactivates the Operator; `false` reactivates. The operation updates `isBlocked` and `updatedAt` only, and remains scoped to `role: "operator"`.
- Deactivated (`isBlocked: true`) accounts are rejected by `authenticate` with `401 Account is unavailable.`, preventing protected Operator workflow actions while retaining historical assignment records.
- Operator deletion is intentionally not implemented in this module; historical records should be preserved by deactivating instead.

### 3.8 Operator workflow

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/requests/assigned` | Operator | Own assigned requests only, paginated/filterable |
| GET | `/api/requests/assigned/:id` | Assigned Operator | Assigned request detail |
| PATCH | `/api/requests/:id/schedule` | Assigned Operator | Save confirmed pickup date/time; status `SCHEDULED` |
| PATCH | `/api/requests/:id/collection` | Assigned Operator | Record actual category weights, proof/notes, collectedAt; calculate final fee; status `AWAITING_PAYMENT` |

#### Recycling endpoints (implemented in `src/modules/recycling/`)

Registered at `/api/recycling`. All endpoints require `Authorization: Bearer <JWT>`, `authorize("operator")`, and the request must have `assignedOperatorId === req.user.id` (otherwise `404`). Blocked accounts are rejected by `authenticate`.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/recycling` | Operator | List assigned requests eligible for recycling (`status: "PAID"`, `paymentStatus: "PAID"`) |
| GET | `/api/recycling/:requestId` | Assigned Operator | Read recycling data (allowed for `PAID` or `COMPLETED` requests with `paymentStatus: "PAID"`) |
| PUT | `/api/recycling/:requestId` | Assigned Operator; request `PAID` + `paymentStatus: "PAID"` | Save per-category recycling records; marks submitted items `PROCESSED` |
| PATCH | `/api/recycling/:requestId/complete` | Assigned Operator; request `PAID` + `paymentStatus: "PAID"` | Mark request `COMPLETED` only after every item is `PROCESSED` |

`PUT /api/recycling/:requestId` body:
```json
{
  "items": [
    {
      "categoryId": "24-hex-category-id",
      "recyclableWeightKg": 3.2,
      "nonRecyclableWeightKg": 0.8,
      "recyclingCentre": "Optional recycling centre name",
      "processingNotes": "Optional processing notes"
    }
  ]
}
```
- One or more request items may be submitted. Every `categoryId` must belong to the request and must not already be `PROCESSED`; duplicate category submissions are rejected (`400`).
- `recyclableWeightKg` and `nonRecyclableWeightKg` must be finite, non-negative numbers (max 10,000 kg each). Values are normalized to 3 decimals and validated using exact thousandth-kg comparison so floating-point error does not break:
  `recyclableWeightKg + nonRecyclableWeightKg === actualWeightKg`.
- `recyclingCentre` and `processingNotes` are optional strings (empty/null stored as `null`). `actualWeightKg` and category snapshots are never modified.
- Each successful item is atomically updated via positional array filters, preserving other items and setting `processingStatus: "PROCESSED"` only after validation. A conditional filter re-verifies `status: "PAID"`, `paymentStatus: "PAID"`, assignment, and that each submitted item is not already processed, preventing duplicate/concurrent processing. Concurrent/stale submissions return `409`.
- Requests in any other payment/status state return `409 Request is not eligible for recycling`.

`PATCH /api/recycling/:requestId/complete`:
- Requires every request item to have `processingStatus: "PROCESSED"` and a valid balanced pair (`recyclable + nonRecyclable === actualWeightKg`); otherwise `409 All request categories must be processed before completing`.
- Uses a conditional `PAID → COMPLETED` update with `assignedOperatorId`, `paymentStatus: "PAID"`, and all-items-processed guards; sets `completedAt` and `updatedAt`. Repeated completion returns `409`.
- The Recycling module never changes `paymentStatus`; `paymentStatus` remains `PAID`. Only the Payments module may set `PAID` after verification.

### 3.9 Payments — Stripe Checkout (implemented in `src/modules/payments/`, Sandbox/Test Mode)

Implemented in `src/modules/payments/` with raw-body webhook handling in `app.ts` before `express.json()`. Stripe Checkout runs in Sandbox/Test Mode (`greencycle sandbox`) only; never switch to Live mode or change BDT.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/api/payments/initiate` | Customer, own eligible `AWAITING_PAYMENT` request | Create Stripe Checkout Session using server-side `finalFee` in BDT; body `{ "requestId": "24-hex-request-id" }`; returns `201` with `paymentId`, `requestId`, `requestNumber`, `amountMinor`, `currency`, `status`, `checkoutUrl`, `sessionId`, `expiresAt` |
| GET | `/api/payments/my` | Customer | Own payment history, paginated (`page`, `limit`, optional `status`) |
| GET | `/api/payments/:paymentId` | Payment owner Customer or Admin | Safe payment detail |
| GET | `/api/payments/:paymentId/status` | Payment owner Customer or Admin | Server-confirmed transaction/request payment status for redirect polling |
| POST | `/api/payments/webhook` | Stripe signature verification only (no user JWT) | Receive raw-body Stripe event and update state idempotently |

- Use **Stripe Checkout only**, in Sandbox/Test Mode (`greencycle sandbox`); never switch to Live mode or change project currency from BDT.
- **Raw-body webhook requirement:** mount `POST /api/payments/webhook` with `express.raw({ type: "application/json" })` **before** `app.use(express.json())`. Verify `stripe-signature` using the environment-specific `STRIPE_WEBHOOK_SECRET` (local CLI secret locally; deployed Dashboard endpoint secret after deployment — never reuse one for the other).
- **Amount/currency:** derive `amountMinor = Math.round(finalFee * 100)` from the request's server-calculated BDT `finalFee` (BDT is two-decimal; Stripe expects integer poisha and lowercase `currency: "bdt"`). Never trust client amounts, fees, currency, or status.
- **State updates:** only verified successful webhook events (`checkout.session.completed` or `checkout.session.async_payment_succeeded`) with authoritative retrieved session `status: "complete"` **and** `payment_status: "paid"` may set transaction `status: "PAID"` plus request `paymentStatus: "PAID"` and request `status: "PAID"` (`AWAITING_PAYMENT → PAID`). Verify session ID/metadata/amount/currency and use idempotent conditional transitions/unique keys.
- `checkout.session.expired` and `checkout.session.async_payment_failed` mark the transaction `FAILED` (with reason) and request `paymentStatus: "FAILED"` only when no paid attempt exists; request `status` remains `AWAITING_PAYMENT` so retry is possible. Never downgrade `PAID`.
- **Stale pending recovery:** `POST /api/payments/initiate` inspects the latest `PENDING` transaction before rejecting with `409`. If a Stripe session exists and Stripe confirms it is expired or terminally failed (or the session is missing), the old transaction/request are conditionally reconciled to `FAILED` so a new attempt can start. Transactions/claims with no `providerSessionId` are cleared only after a 10-minute timeout. Open/processing sessions, or sessions already `complete` + `paid`, still block a new attempt (a paid session is reconciled to `PAID` and initiation returns `Request has already been paid`).
- **Late success after FAILED:** if Stripe authoritatively confirms `complete` + `paid` for a previously `FAILED` transaction and no other `PAID` transaction exists for the request, the transaction/request are reconciled to `PAID`. If another `PAID` transaction exists, the unique partial index remains the final guard; the duplicate payment is logged with `reconciliationRequired: true` / `failureReason: "DUPLICATE_PAYMENT"` and **requires manual reconciliation/refund in Stripe Dashboard** (no automatic refunds are implemented).
- **Consistency handling:** conditional update mismatches in verified payment success processing throw an explicit reconciliation error (`500`, Stripe retries) rather than silently acknowledging a paid event. Recoverable transaction/request updates remain idempotent for Stripe retries without requiring replica-set transactions.
- **Client URL configuration:** in production, a missing `CLIENT_URL` fails with `503 Payment client URL is not configured.` rather than redirecting Checkout to localhost; local development may fall back to `http://localhost:3000`.
- Browser success/cancel redirects are **not** proof of payment; the frontend result page only polls `GET /api/payments/:paymentId/status`. No client-triggered `/verify` route is needed for Stripe Checkout.
- Local/deployed webhook setup, test cards, environment variables, and troubleshooting are documented in **Section 8** of this document.

### 3.10 Notifications, AI and uploads

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/notifications` | Authenticated | Current user's notifications |
| PATCH | `/notifications/:notificationId/read` | Owner | Mark one read |
| PATCH | `/notifications/read-all` | Authenticated | Mark own notifications read |
| DELETE | `/notifications/:notificationId` | Owner | Delete own notification if supported |
| POST | `/ai/chat` | Authenticated or public by product policy | Recycling assistant message |
| POST | `/uploads/image` | Authenticated, resource/role restricted | Validate and upload image |

AI key and Cloudinary secret stay on backend.

### 3.11 Dashboard APIs

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/dashboard/customer` | Customer | Customer summary and recent requests |
| GET | `/dashboard/operator` | Operator | Assigned work summary and charts |
| GET | `/dashboard/admin` | Admin | Platform-wide statistics and charts |

Choose one canonical dashboard endpoint per role. Do not keep duplicate paths such as both `/operator/dashboard` and `/dashboard/operator`.

## 4. Middleware order in route definitions

Example:

```js
router.patch(
  "/:requestId/schedule",
  authenticate,
  requireRole("operator"),
  validate(scheduleRequestSchema),
  operatorController.scheduleRequest
);
```

The controller/service must still check that the request is assigned to the authenticated Operator and that its current status allows scheduling.

For an Admin-only endpoint:

```js
router.post(
  "/",
  authenticate,
  requireRole("admin"),
  validate(createCategorySchema),
  categoryController.create
);
```

For a Customer-owned endpoint:

```js
router.patch(
  "/:requestId/cancel",
  authenticate,
  requireRole("customer"),
  validate(cancelRequestSchema),
  requestController.cancelOwnRequest
);
```

The service/repository query must include both request ID and authenticated customer ID; do not fetch by ID and assume the frontend is honest.

## 5. Pagination, search, sort and filter

Recommended query pattern:

`GET /admin/requests?page=1&limit=10&search=GC-1001&status=REQUESTED&paymentStatus=UNPAID&sortBy=createdAt&sortOrder=desc`

Rules:
- Validate and cap `limit` (for example, maximum 100).
- Whitelist allowed `sortBy` fields; never pass arbitrary client field names directly to MongoDB sort.
- Escape/limit search input; use indexed fields or safe text search.
- Build filters from an allowlist.
- Return `items`, `page`, `limit`, `totalItems`, `totalPages`.
- Apply the same pattern to Operator requests, categories, Operators and areas where relevant.

## 6. Controller/service/repository example flow

Example request creation:

```text
POST /requests
  -> authenticate
  -> requireRole("customer")
  -> validate(createRequestSchema)
  -> requestController.create
  -> requestService.createRequest(authenticatedUser, input)
  -> validate active categories and area
  -> read current category prices
  -> create request with price snapshots and REQUESTED/UNPAID statuses
  -> create notification
  -> return 201 + safe request response
```

Controller stays small:

```js
export const create = async (req, res, next) => {
  try {
    const result = await requestService.createRequest(req.user, req.body);
    res.status(201).json({
      success: true,
      message: "Collection request created",
      data: result
    });
  } catch (error) {
    next(error);
  }
};
```

## 7. API acceptance checklist

- [ ] All routes mounted under `/api`.
- [ ] Every private route verifies JWT.
- [ ] Role middleware applied where required.
- [ ] Ownership/assignment verified at service or query level.
- [ ] Request body/query/params validated.
- [ ] Pagination/filter/sort implemented server-side where required.
- [ ] Correct HTTP codes and consistent response envelope.
- [ ] No secrets or internal stack traces returned.
- [ ] Payment webhook is provider-verified and idempotent.
- [ ] Workflow transitions reject invalid current states.

## 8. Stripe Sandbox / Test Mode Testing & Deployment Guide

**Scope/status:** The Payments module is implemented in `backend/src/modules/payments/` and registered at `/api/payments` with the raw webhook route mounted before global `express.json()`. Local and deployed Sandbox payment testing must still be performed; **deployed Sandbox payment testing has not been performed yet in this implementation task.** Do not switch to Live mode and do not change BDT.

### 8.1 Environment variables

**Local backend `.env`:**
- `STRIPE_SECRET_KEY=sk_test_...` — Sandbox secret key from `greencycle sandbox`, Test Mode only.
- `STRIPE_WEBHOOK_SECRET=whsec_...` — **local Stripe CLI listener secret** (see below), local development only.
- `CLIENT_URL=http://localhost:3000` — local frontend origin for Checkout success/cancel URLs.
- Existing `MONGODB_URI`, `DB_NAME`, and auth/JWT variables.

**Deployed backend environment:**
- `STRIPE_SECRET_KEY=sk_test_...` — same Sandbox/Test Mode secret key.
- `STRIPE_WEBHOOK_SECRET=whsec_...` — signing secret from the **deployed Dashboard webhook endpoint**. Must be different from the local CLI secret; never deploy the local CLI secret for the deployed endpoint.
- `CLIENT_URL=https://<deployed-frontend-domain>` — deployed frontend origin for Checkout success/cancel URLs.
- Existing production-like database/auth variables.

**Frontend:** `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...` is public and may be used for future Stripe.js integration; hosted Checkout redirect does not require it. Never expose `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET` in frontend code, logs, or Git.

### 8.2 Local development workflow (Stripe CLI)

1. Start the backend server (`cd backend && npm run dev`; default API port `5000`).
2. In a separate terminal start the Stripe CLI listener and **keep it running** during local webhook testing:
   ```bash
   stripe listen --forward-to localhost:5000/api/payments/webhook
   ```
3. Copy the `whsec_...` signing secret printed by Stripe CLI into backend `.env` as `STRIPE_WEBHOOK_SECRET`.
4. Restart the backend if `.env` changed.
5. Start the frontend, initiate Pay Now for an eligible request, and complete Checkout with the test card below.
6. Stripe CLI forwards webhook events to the local endpoint; verify the backend updates payment state only from the verified event.

> The local CLI secret is for local forwarding only. Do not copy it to the deployed environment and do not use the deployed Dashboard secret for local CLI forwarding.

### 8.3 Deployed Sandbox webhook workflow

1. Open Stripe Dashboard and select the **`greencycle sandbox`** environment (not Live).
2. Navigate to **Developers → Webhooks** and create a webhook endpoint:
   ```text
   https://<deployed-backend-domain>/api/payments/webhook
   ```
3. Subscribe the endpoint to:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
4. Copy the signing secret generated for this deployed endpoint.
5. Configure it in the deployed backend environment as `STRIPE_WEBHOOK_SECRET`.
6. Redeploy/restart the backend and ensure `STRIPE_SECRET_KEY` is from the same `greencycle sandbox` Test Mode environment.

Stripe CLI is **not required** for deployed webhook delivery; Stripe delivers events directly to the public HTTPS endpoint. The endpoint must be reachable from Stripe over the public internet and the backend must mount it with raw JSON body handling before global `express.json()` once the Payments module is implemented.

### 8.4 Stripe Sandbox test card

Use only in Test Mode:
- **Card number:** `4242 4242 4242 4242`
- **Expiry:** any future date
- **CVC:** any three digits
- **ZIP/postal code:** any valid test postal code

Test payments do not charge real money. The deployed backend must use Sandbox credentials (`sk_test_...`), the deployed webhook must belong to the same `greencycle sandbox` environment as that secret key, and Live credentials cannot be used with test cards. Never switch to Live mode for this project.

### 8.5 Troubleshooting webhook errors

| Symptom | Likely cause / fix |
|---|---|
| `400` signature verification failed | Wrong `STRIPE_WEBHOOK_SECRET` (local CLI secret vs deployed Dashboard secret mixed up), wrong webhook path, or raw body was consumed/modified. Ensure webhook route uses `express.raw({ type: "application/json" })` before `express.json()` and verify exact `stripe-signature` header. |
| Local events not received | Backend not running, wrong port/forward URL, Stripe CLI stopped, or backend not restarted after changing `.env`. Keep `stripe listen --forward-to localhost:5000/api/payments/webhook` running. |
| Deployed events not received | Endpoint URL is not public/HTTPS or path is wrong; webhook created in wrong environment (must be `greencycle sandbox`); events not subscribed; deployed `STRIPE_WEBHOOK_SECRET` still holds the local CLI secret. |
| `500` webhook delivery / repeated retries | Check backend logs (never log secrets/raw body) and Stripe Dashboard → Webhooks delivery attempts. Fix transient DB/Stripe errors; Stripe retries until `2xx`. Handler must be idempotent so retries do not duplicate payment. |
| Payment stays `PENDING` after test payment | Check webhook delivery and session metadata/amount/currency verification; confirm `checkout.session.completed` has session `status: "complete"` and `payment_status: "paid"` and matches stored transaction session/request/customer. |
| Request stays `PENDING` after expiry/failure webhook missed | `POST /api/payments/initiate` inspects/reconciles stale pending sessions (expired/terminally failed/missing session, or no session after 10-minute timeout). If still blocked, replay the webhook from Stripe Dashboard or inspect the pending transaction/session. |
| Duplicate payment / two successful sessions | Unique partial index allows one `PAID` transaction per request; duplicate is marked `DUPLICATE_PAYMENT` and logged with `reconciliationRequired: true`. Manually verify and refund in Stripe Dashboard; automatic refunds are not implemented. |
| Stripe API currency/amount error | Confirm Sandbox key belongs to US `greencycle sandbox`, amount uses integer poisha from `Math.round(finalFee * 100)`, and fee is positive/meets Stripe minimum. Do not change BDT or switch to Live credentials. |

### 8.6 Payment architecture verification checklist (after implementation)

- [ ] Checkout Session created server-side from owned request's `finalFee` only, in `bdt` with integer poisha amount.
- [ ] Raw-body webhook signature verified with the environment-specific `STRIPE_WEBHOOK_SECRET`.
- [ ] Webhook verifies session ID/metadata, amount, currency, and paid status before updates.
- [ ] Webhook processing is idempotent; duplicate/out-of-order events cannot double-apply or downgrade `PAID`.
- [ ] Request `paymentStatus` and `status` become `PAID` only after a verified successful payment event; no redirect/query parameter can mark PAID.
- [ ] Expired/failed sessions leave request `AWAITING_PAYMENT` and allow safe retry without overwriting paid transactions.
- [ ] BDT remains the project currency; no Live mode credentials or secrets are committed.
