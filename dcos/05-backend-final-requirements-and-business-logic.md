# 05 — Backend Final Requirements & Complete Business Logic

**Source of truth:** Assignment-10_CAT_0014.pdf.  
**Scope:** backend must-have checklist and business rules for all three roles.

## 1. Required backend stack and integrations

As listed by the assignment:
- Node.js.
- Express.js.
- TypeScript or JavaScript.
- MongoDB.
- Mongoose.
- Better Auth, MongoDB adapter, JWT integration and RBAC.
- Stripe Checkout only in Sandbox/Test Mode (`greencycle sandbox`); do not switch to Live mode. BDT is the fixed project currency.
- Google Gemini API or another suitable AI API.
- Cloudinary or another suitable image-hosting service.

**GreenCycle implementation decision:** use native MongoDB Node.js driver instead of Mongoose. This is a deliberate deviation from the PDF Tech Stack section and may carry rubric risk. All backend examples/docs here use the native driver.

## 2. Exactly three roles and permissions

### Customer
- Public registration/login.
- Create collection requests.
- Read only own requests.
- Cancel own request only in allowed early statuses.
- Read own payments and notifications.
- Pay final fee through the configured gateway.
- Use AI recycling assistant.
- Manage own allowed profile fields.

### Operator
- Account created by Admin only.
- Read only requests assigned to that Operator.
- Schedule assigned pickups.
- Record actual collected weights, optional proof image and notes.
- See backend-calculated final fee.
- Record recyclable and non-recyclable weights.
- Mark category processing complete and complete eligible request.
- Read own notifications and manage own allowed profile fields.

### Admin
- Secure initial Admin setup; no public Admin registration.
- Create/manage Operator accounts.
- Create/update/deactivate waste categories and prices.
- Manage service areas.
- View all requests.
- Approve/reject requests.
- Assign/reassign Operators before collection begins.
- View platform-wide dashboard statistics.
- Read own notifications and manage own allowed profile fields.

## 3. Core business lifecycle

```text
Customer submits request
       |
       v
REQUESTED
       |
       +---- Admin rejects ----> REJECTED
       |
       v
Admin approves and assigns Operator
       |
       v
APPROVED
       |
       v
Operator confirms pickup schedule
       |
       v
SCHEDULED
       |
       v
Operator collects and records actual weights
       |
       v
COLLECTED
       |
       v
Backend calculates final fee
       |
       v
AWAITING_PAYMENT
       |
       v
Customer pays; gateway verification succeeds
       |
       v
PAID
       |
       v
Operator records recycling/sorting per category
       |
       v
All categories PROCESSED
       |
       v
COMPLETED
```

Alternative terminal/early outcome:
- `CANCELLED`: eligible cancellation before collection begins, subject to rules.
- `REJECTED`: Admin rejection before collection.

Request status enum:
`REQUESTED`, `APPROVED`, `REJECTED`, `SCHEDULED`, `COLLECTED`, `AWAITING_PAYMENT`, `PAID`, `COMPLETED`, `CANCELLED`.

Payment status enum:
`UNPAID`, `PENDING`, `PAID`, `FAILED`.

Per-category processing status:
`PENDING`, `PROCESSED`.

Keep these three status dimensions separate.

## 4. Customer business logic

### 4.1 Registration
- Public registration creates Customer only.
- Ignore/reject any client-supplied role.
- Prevent duplicate email according to Better Auth rules.
- Validate name, email, password and phone.
- Never expose password or password hash in API responses.

### 4.2 Create collection request
1. Authenticate Customer.
2. Validate at least one selected category.
3. Verify every category exists and is active.
4. Validate estimated weight per category is greater than zero and within configured limits.
5. Validate selected area exists and is active.
6. Validate pickup date/time and required address.
7. Read current category prices from database; never trust client-supplied prices.
8. Save category name and price snapshots with each request item.
9. Calculate estimated fee on backend.
10. Generate unique request number.
11. Set request status `REQUESTED` and payment status `UNPAID`.
12. Save optional description/image.
13. Create Customer notification.
14. Return safe request details.

Estimated fee:

`Estimated Fee = Σ (Estimated Weight per Category × Saved Price per KG)`

Use integer minor units for money and a consistent weight precision.

### 4.3 Read requests
- Customer sees only records where `customerId` matches authenticated user.
- Search/filter/pagination must be applied on server.
- Request details include category/weight, pickup, assigned Operator when available, statuses, fee, timeline and recycling data as allowed.

### 4.4 Cancel request
- Customer may cancel only if status is `REQUESTED`, `APPROVED` or `SCHEDULED`.
- Reject cancellation once collection is recorded or later.
- Use conditional update against current status to avoid races.
- Set `CANCELLED` and `cancelledAt`.
- Notify relevant Operator/Admin as appropriate.
- If a payment attempt exists, reconcile/cancel it safely according to gateway state; never silently mark a paid transaction unpaid.

### 4.5 Payment
- Customer may initiate payment only for own eligible request with a server-calculated final fee.
- Backend creates payment session.
- Customer is redirected to the one configured gateway.
- Backend verifies provider callback/webhook and transaction amount/currency/reference.
- Only verified success sets transaction `PAID`, request payment status `PAID` and request status `PAID`.
- Failed attempt sets transaction `FAILED` and request payment status `FAILED` only if no successful payment already exists.
- Customer can retry failed attempt if business state allows.
- Prevent duplicate successful payments.

## 5. Admin business logic

### 5.1 Waste category management
- Admin creates category with name, description, image and price/kg; image required.
- Validate unique name/slug and valid price.
- Admin can update details and price.
- Public endpoints show only active categories.
- Historical request price snapshots remain unchanged after category price updates.
- If category is referenced by historical requests, prefer deactivation over hard deletion.

### 5.2 Service area management
- Admin creates and updates area.
- Only active areas are offered for new requests.
- Deactivate area instead of deleting when referenced by requests.

### 5.3 Operator management
- Only Admin creates Operator account.
- Validate unique email, name, phone and temporary password.
- Assign role `operator` server-side.
- Never accept `admin` role through Operator creation.
- Admin can update permitted fields and activate/deactivate.
- Do not delete Operator records that have historical assignments; deactivate instead.
- Deactivated Operator cannot receive new assignments or perform protected workflow actions. Existing assignments must be reassigned by Admin or handled according to an explicit policy.

### 5.4 Request approval/rejection
- Admin views all requests.
- Approve only valid `REQUESTED` requests.
- Approval must assign an active Operator; either in the same operation or through a clearly defined follow-up assignment step.
- Reject only pre-collection request and require rejection reason.
- Notify Customer on approval/rejection.
- Reassignment allowed before collection begins; update assignment and notify relevant parties.
- Prevent invalid or stale state transitions.

## 6. Operator business logic

### 6.1 Assigned request visibility
- Operator can query only requests whose `assignedOperatorId` equals authenticated Operator ID.
- Never rely on frontend filtering.
- Verify assignment again before every mutation.

### 6.2 Scheduling
- Operator can schedule an assigned `APPROVED` request.
- Validate date/time slot.
- Save scheduled pickup date/time.
- Set status `SCHEDULED`.
- Notify Customer.

### 6.3 Collection and actual weight
- Operator can record collection only for their assigned, eligible scheduled request.
- Record actual weight for every collected category.
- Validate each actual weight is positive and reasonable.
- Optional collection proof image and notes.
- Save `collectedAt`.
- Set status `COLLECTED`.
- Calculate final fee from actual weights and price snapshots, not current category prices and not frontend values.
- Set status `AWAITING_PAYMENT` when final fee is ready.
- Notify Customer with final amount.

Final fee:

`Final Fee = Σ (Actual Weight per Category × Saved Price per KG Snapshot)`

### 6.4 Recycling and sorting
- Processing can happen after successful payment (`PAID`).
- For every category item, record:
  - recyclable weight,
  - non-recyclable weight,
  - optional recycling-centre reference/name,
  - processing notes,
  - processing status.
- Validate:
  `Recyclable Weight + Non-Recyclable Weight = Actual Collected Weight`
- Use a defined rounding tolerance only if the business explicitly allows it; otherwise require exact precision after normalization.
- Mark each category `PROCESSED` only when required data is valid.
- Operator can mark request `COMPLETED` only when all items are `PROCESSED`.
- Set `completedAt` and notify Customer.

## 7. Payment gateway business logic

- Use Stripe Checkout only, in Sandbox/Test Mode (`greencycle sandbox`); never switch to Live mode or change BDT.
- Create Checkout Session server-side using request ID, customer ID, server-calculated `finalFee` and `BDT`; convert to Stripe integer minor units as `Math.round(finalFee * 100)` poisha and send lowercase `currency: "bdt"`. Never trust client amounts/currency.
- Store a unique transaction record with idempotency key/provider session ID and safe metadata only.
- Verify raw-body webhook signature using `STRIPE_WEBHOOK_SECRET` (local Stripe CLI secret locally; separate deployed Dashboard endpoint secret after deployment).
- Verify provider session ID/metadata, PaymentIntent reference, amount, currency and expected paid status before updates.
- Process webhook events idempotently with conditional updates; repeated events must not duplicate payment or downgrade `PAID`.
- Handle `checkout.session.completed` (only when session `status === "complete"` and `payment_status === "paid"`), `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`.
- Use unique provider session/PaymentIntent identifiers, unique idempotency keys, and a unique partial index allowing only one `PAID` transaction per request.
- Duplicate successful payment sessions are prevented by atomic request claims and the partial unique index; if two sessions both verify as paid, the duplicate is recorded/logged and **requires manual reconciliation/refund in Stripe Dashboard** (no automatic refunds).
- Never trust client redirect/callback parameters alone; success/cancel redirects only navigate the UI, which polls server-confirmed status.
- Do not allow amount changes from browser.
- Never store card number, CVV, raw webhook bodies, or gateway secrets in MongoDB/logs.
- Keep payment status separate from request status; only verified successful payment webhook events set `paymentStatus: "PAID"` and request `status: "PAID"`.
- A failed/expired attempt must not overwrite an already verified paid transaction; leave request `AWAITING_PAYMENT` with retryable payment state.
- Local/deployed Stripe Sandbox setup, Stripe CLI usage, test card (`4242 4242 4242 4242`), and troubleshooting are in `dcos/02-api-development-and-route-handling.md` section 8.

## 8. AI assistant business logic

- Expose one backend endpoint for chat.
- Validate message length and rate-limit requests.
- Keep AI provider key in backend environment variables.
- Assistant may explain waste categories, accepted materials, recycling practices, waste-reduction tips and platform workflow.
- Do not allow AI to change request status, create payments, assign Operators or reveal private records.
- Do not present generated answers as official database facts.
- AI image classification, image generation and advanced automation are not required.

## 9. Image upload business logic

Use Cloudinary or suitable image host:
- Waste category image: required.
- Customer profile image: optional.
- Operator profile image: optional.
- Waste image: optional.
- Collection proof image: optional.

Validate file size, MIME type and allowed image formats server-side. Do not trust browser-provided MIME type alone. Use signed upload or backend-mediated upload. Store only hosted URL and necessary public metadata. Never expose Cloudinary secret.

## 10. Notifications

Store notifications in MongoDB with `userId`, type, title, message, related resource, read state and created date.

Required examples:
- New collection request.
- Request approved.
- Request rejected.
- Pickup scheduled.
- Waste collected.
- Payment completed.
- Recycling completed.

Fetch notifications using normal APIs; real-time WebSocket is not required. Every read/update/delete must be scoped to the authenticated user.

## 11. Dashboard and aggregation requirements

Use actual database records, not hardcoded values.

Required statistics:
- Total collected waste by category.
- Total recyclable and non-recyclable waste.
- Monthly waste collection statistics.
- Monthly revenue.
- Area-wise collection statistics.
- Recycling-centre performance.
- Collection request status distribution.

Role dashboards:
- Customer: own request counts, scheduled/completed requests, own collected weight and paid amount.
- Operator: own assigned request counts, collection statistics and category distribution.
- Admin: platform-wide customer/operator/request counts, waste/recycling/revenue statistics and charts.

For metrics without underlying records (e.g. centre performance if no centre is recorded), do not fabricate data. Add a minimal internal field/collection if required by the assignment metric.

## 12. Search, sorting, filtering and pagination

Advanced search/filter/sort/pagination is required for relevant Admin and Operator pages:
- Admin requests: request number, Customer, status, payment status, area, Operator, date.
- Operator assigned requests: request number, status, area, date and permitted Customer fields.
- Admin categories: name, active status.
- Admin Operators: name/email/active status.
- Admin areas: name/city/active status.

Rules:
- Server-side filtering and pagination.
- Whitelist sort fields.
- Cap page size.
- Add indexes for frequent filters.
- Return total count and page metadata.

## 13. Validation and data integrity

Validate on backend even when frontend uses React Hook Form/Zod:
- Registration and login constraints (Better Auth plus application validation).
- Collection request category/weight/address/date/area.
- Category creation and pricing.
- Operator creation.
- Actual collection quantities.
- Recycling quantities.
- Payment amount/currency/reference/provider response.
- Upload file type/size.
- Query parameters and IDs.

Use conditional updates for state transitions. Use MongoDB transactions for multi-document atomic updates where supported, especially payment confirmation and request/notification changes. Ensure webhook processing is retry-safe.

## 14. Error handling and operational requirements

- Central Express error handler.
- Consistent JSON error response.
- Custom frontend-facing 404, 500, unauthorized and access-denied states.
- Correct `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500` responses.
- Request logging without tokens, passwords or secrets.
- CORS restricted to frontend origins.
- Graceful database connection handling.
- Environment variables for secrets.
- `.env.example` included; `.env` excluded from Git.
- Production backend URL configured and tested.
- Validate image uploads and request body size.
- Rate-limit AI/upload endpoints.
- Never expose stack traces or provider secrets.

## 15. Explicitly out of scope

Do not treat these as required:
- Real-time WebSocket notifications.
- Complicated batch management.
- Automated transportation.
- External recycling-centre integration.
- AI image classification.
- AI image generation.
- Advanced AI automation.

## 16. Backend completion checklist

### Architecture
- [ ] Express app, server and environment configuration.
- [ ] Feature-based modules with routes/controller/service/repository/validation.
- [ ] Central MongoDB connection and collection access.
- [ ] Central error handler and response conventions.

### Authentication/security
- [ ] Better Auth integration and JWT verification.
- [ ] Exactly three roles.
- [ ] Public sign-up creates Customer only.
- [ ] Admin-only Operator creation.
- [ ] Role middleware.
- [ ] Customer ownership checks.
- [ ] Operator assignment checks.
- [ ] Input validation, CORS, rate limits and safe logging.

### Database
- [ ] User/auth, categories, areas, requests, transactions, notifications collections.
- [ ] Request category/price snapshots.
- [ ] Correct indexes and unique constraints.
- [ ] Consistent ID types and UTC dates.
- [ ] Safe update and transaction patterns.

### Business APIs
- [ ] Public categories/areas.
- [ ] Customer create/list/detail/cancel request.
- [ ] Admin category/area/Operator management.
- [ ] Admin approve/reject/assign/reassign.
- [ ] Operator schedule/collect/recycle/complete.
- [ ] Payment session, webhook verification and idempotency.
- [ ] Notifications.
- [ ] AI chat.
- [ ] Image upload.

### Analytics/challenges
- [ ] Advanced search/filter/sort/pagination.
- [ ] Actual MongoDB aggregation for required dashboard metrics.
- [ ] Payment duplicate prevention and provider verification.
- [ ] Actual-weight and recycling-weight validation.

### Delivery
- [ ] `.env.example`; secrets excluded from Git.
- [ ] README with setup, environment and API documentation.
- [ ] Tested deployed backend URL.
- [ ] GitHub repository.
- [ ] Admin, Operator and Customer demo credentials prepared securely for submission.
