# 01 — Backend Flow & Modular Architecture

**Project:** GreenCycle — Smart Waste Collection & Recycling Platform  
**Specification:** Assignment-10_CAT_0014.pdf  
**Implementation decision:** Use the native MongoDB Node.js driver with MongoDB Atlas, as previously decided for GreenCycle. The assignment's Tech Stack section lists Mongoose, so native-driver use is a deliberate deviation that may carry rubric risk. This document does not describe the native driver as Mongoose.

## 1. Backend goals

The backend is the single source of truth for:
- Authentication-token verification, roles and resource ownership.
- Customer requests and the request lifecycle.
- Waste categories and service areas.
- Admin approval/rejection and Operator assignment.
- Pickup scheduling and actual collected weights.
- Server-side final-fee calculation.
- Payment-session creation and payment-gateway verification.
- Recycling records and completion.
- In-app notifications.
- AI recycling assistant integration.
- Image uploads.
- Dashboard statistics and MongoDB aggregation.
- Validation, error handling, security and data integrity.

Never trust the frontend to decide a user's role, request owner, assigned Operator, final fee, payment success, actual workflow status or recycling totals.

## 2. High-level backend request flow

```text
Client (Next.js)
  |
  | HTTP request + Bearer JWT (private API)
  v
Express application
  |
  +-- CORS / security headers / request logging
  +-- JSON and URL-encoded body parsing
  +-- central API router (/api)
  |
  v
Feature route
  |
  +-- authenticateToken (private endpoints)
  +-- requireRole (role restriction)
  +-- ownership / assignment check (resource restriction)
  +-- request validation
  |
  v
Controller
  |  Parse validated input; call service; format HTTP response
  v
Service
  |  Business rules, workflow transitions, calculations, transactions
  v
Repository / database query module
  |  Native MongoDB driver queries and aggregation pipelines
  v
MongoDB Atlas
```

External integrations are called by dedicated services:
- Better Auth JWT/JWKS: token verification.
- SSLCommerz OR Stripe: payment provider (choose one only).
- Gemini or another suitable AI API: chatbot.
- Cloudinary or another suitable image host: image upload.

## 3. Modular architecture

Use feature-based modules. Each module owns its routes, controller, service, validation and repository functions. Shared infrastructure is kept outside feature modules.

```text
backend/
├── package.json
├── .env
├── .env.example
├── README.md
└── src/
    ├── server.js
    ├── app.js
    ├── config/
    │   ├── env.js
    │   └── database.js
    ├── application/
    │   ├── routes.js
    │   └── error-handler.js
    ├── infrastructure/
    │   ├── mongodb/
    │   │   ├── client.js
    │   │   ├── collections.js
    │   │   └── indexes.js
    │   ├── auth/
    │   │   └── verify-jwt.js
    │   ├── payments/
    │   │   └── gateway-client.js
    │   ├── uploads/
    │   │   └── cloudinary-client.js
    │   └── ai/
    │       └── ai-client.js
    ├── middleware/
    │   ├── authenticate.js
    │   ├── authorize-role.js
    │   ├── require-owner.js
    │   ├── require-assigned-operator.js
    │   ├── validate.js
    │   ├── rate-limit.js
    │   └── not-found.js
    ├── utils/
    │   ├── api-error.js
    │   ├── async-handler.js
    │   ├── pagination.js
    │   └── response.js
    └── modules/
        ├── users/
        ├── categories/
        ├── areas/
        ├── requests/
        ├── operators/
        ├── payments/
        ├── recycling/
        ├── notifications/
        ├── dashboard/
        ├── ai/
        └── uploads/
```

Recommended module file pattern:

```text
modules/categories/
  category.routes.js
  category.controller.js
  category.service.js
  category.repository.js
  category.validation.js
```

For modules with multiple related resources, split files by resource when necessary. Do not create one huge controller or one giant route file.

## 4. Responsibility of each layer

### `server.js`
- Load environment configuration.
- Connect to MongoDB before accepting requests.
- Create indexes on startup or through a controlled setup script.
- Start Express on configured `PORT`.
- Handle graceful shutdown and close MongoDB connection.

### `app.js`
- Create Express app.
- Register security, CORS, body parsing and logging middleware.
- Mount `/api` router.
- Register not-found and central error middleware.

### Routes
- Declare HTTP method and path.
- Attach authentication, role and validation middleware in the correct order.
- Call controller methods.
- Do not contain business logic or database queries.

### Controllers
- Read `req.params`, validated `req.body`, `req.query` and authenticated `req.user`.
- Call service methods.
- Return suitable HTTP status and response envelope.
- Do not calculate fees or write complicated MongoDB queries.

### Services
- Implement business rules and workflow transitions.
- Check preconditions and current status.
- Calculate final fees from saved server-side prices and actual weights.
- Coordinate repository calls and external services.
- Enforce idempotency for payments and processing.

### Repositories
- Contain native MongoDB driver operations.
- Use collection handles from a central database module.
- Keep query filters and aggregation pipelines reusable/testable.
- Do not return unrestricted private fields.

### Middleware
- Verify JWT.
- Enforce roles, ownership and Operator assignment.
- Validate request input.
- Apply rate limits where appropriate.

## 5. Startup and environment

Example `.env.example` keys (use actual provider variables required by chosen SDK):

```env
NODE_ENV=development
PORT=5000
FRONTEND_URL=http://localhost:3000
MONGODB_URI=
MONGODB_DB_NAME=GreenCycle
BETTER_AUTH_URL=
BETTER_AUTH_JWKS_URL=
JWT_ISSUER=
JWT_AUDIENCE=
PAYMENT_PROVIDER=sslcommerz
PAYMENT_STORE_ID=
PAYMENT_STORE_PASSWORD=
PAYMENT_API_URL=
GEMINI_API_KEY=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

- Never commit `.env`.
- Never expose database, JWT, payment, AI or Cloudinary secrets in `NEXT_PUBLIC_*`.
- Validate required environment variables at startup and fail clearly if missing.
- Configure production CORS to allow only the deployed frontend origin(s).

## 6. Dependency direction

Keep dependencies moving inward:

`Route → Controller → Service → Repository → MongoDB`

Services may call integration adapters. Repositories must not call controllers. Controllers must not contain direct business logic. Avoid circular imports between modules.

## 7. Cross-module ownership

| Module | Owns |
|---|---|
| users | User profile fields and safe user lookups; Better Auth remains authentication authority |
| categories | Waste category records and saved pricing source |
| areas | Active collection service areas |
| requests | Request lifecycle, request items, approval, assignment, collection and fee |
| operators | Operator administration and assignment-related queries |
| payments | Gateway session, transaction records, verification and idempotency |
| recycling | Per-category recyclable/non-recyclable processing |
| notifications | User-scoped notification creation and reads |
| dashboard | Aggregation pipelines and role-specific summaries |
| ai | Secure AI provider integration |
| uploads | File validation and hosted-image operations |

## 8. Error and response conventions

Success:

```json
{
  "success": true,
  "message": "Request created successfully",
  "data": {}
}
```

Failure:

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": []
}
```

Use consistent HTTP codes: `200` read/update, `201` create, `204` successful no-content delete if used, `400` invalid input, `401` unauthenticated, `403` forbidden, `404` missing resource, `409` invalid state/conflict, `422` semantic validation, `429` rate limited, `500` unexpected server error.

Do not leak stack traces, secrets, raw database errors or payment credentials to clients.

## 9. Implementation order

1. Environment, Express app and MongoDB connection.
2. Collection constants, indexes and shared error handling.
3. Better Auth JWT verification and role middleware.
4. Categories and service areas.
5. Customer request creation and reading.
6. Admin request approval/rejection and Operator assignment.
7. Operator scheduling and collection.
8. Payment integration and webhook verification.
9. Recycling records and completion.
10. Notifications and uploads.
11. Dashboard aggregation pipelines.
12. AI assistant.
13. Integration tests, security checks and deployment.
