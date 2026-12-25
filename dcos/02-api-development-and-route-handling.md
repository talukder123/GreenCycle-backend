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
- Payment and recycling endpoints are not implemented here; `paymentStatus` and per-item recycling fields remain available for the Payments and Recycling modules. Notifications are also left for the Notifications module.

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
| GET | `/api/operator/recycling` | Operator | Own eligible recycling work (future Recycling module) |
| GET | `/api/operator/requests/:requestId/recycling` | Assigned Operator | Read category processing data (future) |
| PUT | `/api/operator/requests/:requestId/recycling` | Assigned Operator | Save category recycling records (future) |
| PATCH | `/api/operator/requests/:requestId/complete` | Assigned Operator | Complete after all category records processed (future) |

### 3.9 Payments — choose one provider

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/payments/initiate` | Customer, own eligible request | Create payment session for final fee |
| GET | `/payments/my` | Customer | Own payment history |
| GET | `/payments/:paymentId` | Payment owner/Admin as permitted | Payment detail |
| GET | `/payments/:paymentId/status` | Payment owner/Admin | Server-confirmed payment status |
| POST | `/payments/webhook` | Gateway verification, not ordinary user JWT | Receive and verify provider event |
| POST | `/payments/:paymentId/verify` | Secure provider return flow if required | Verify transaction directly with provider |

Use SSLCommerz OR Stripe. Exact callback/webhook contract depends on the chosen provider. Webhook must verify provider authenticity and transaction data. Browser redirect is never proof of payment.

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
