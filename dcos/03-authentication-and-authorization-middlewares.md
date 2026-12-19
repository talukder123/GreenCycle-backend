# 03 — Authentication & Authorization Middlewares

**Authentication provider:** Better Auth  
**Backend:** Express  
**Token verification:** JWT verification using the Better Auth JWKS/public-key endpoint (for example, with `jose`, when compatible with the configured Better Auth JWT plugin). Confirm the actual token issuer, audience, algorithm and claim names from the project's Better Auth configuration; do not guess claim structure.

## 1. Authentication versus authorization

- **Authentication:** Who is making this request? Verify the JWT signature and claims.
- **Authorization:** Is this authenticated user allowed to perform this action? Check role, ownership, assignment and workflow state.

A valid JWT does not automatically mean permission to access every record.

## 2. Role model

Exactly three roles:
- `customer`
- `operator`
- `admin`

Rules:
- Public registration creates Customer only.
- Admin is established through secure initial setup.
- Only Admin creates Operator accounts.
- A user cannot set or update their own role.
- Never trust a role sent in request body, query string or local storage.
- Backend reads identity/role from verified token and/or trusted user record.

## 3. Token verification flow

```text
Incoming request
  |
  v
Read Authorization header
  |
  +-- missing/invalid Bearer format -> 401
  |
  v
Verify JWT signature using trusted Better Auth JWKS/public key
  |
  +-- bad signature / expired / invalid claims -> 401
  |
  v
Validate issuer, audience, expiry and allowed algorithm
  |
  v
Resolve stable user ID and trusted role
  |
  +-- missing/deactivated user -> reject according to account policy
  |
  v
Attach safe identity to req.user
  |
  v
Continue to role/ownership middleware
```

Important:
- Use the exact JWKS URL and issuer configured for the deployed Better Auth instance.
- Do not accept `alg: none` or arbitrary algorithms.
- Cache JWKS safely using the JWT library's remote JWK set helper.
- Validate `iss`, `aud`, `exp`, and `sub`/stable user identifier according to the real token format.
- Do not log raw tokens.
- If token does not carry a trusted role, load the current role from MongoDB using verified user ID.
- If token role is used, ensure role changes invalidate/refresh old privileges or compare against trusted current user data.

## 4. Middleware responsibilities

### `authenticate`
- Read Bearer token.
- Verify signature and standard claims.
- Resolve user identity and current role.
- Attach `req.user = { id, role, ...safeFields }`.
- Return `401` for missing/invalid/expired token.
- Never attach unverified decoded claims as trusted identity.

### `requireRole(...roles)`
- Must run after `authenticate`.
- Allow only listed roles.
- Return `403` when role is valid but not allowed.
- Example: `requireRole("admin")`.

### Resource ownership middleware
- Verify a Customer owns the request/payment/notification being accessed.
- Prefer ownership-constrained repository queries such as `{ _id: requestId, customerId: req.user.id }`.
- Return `404` for inaccessible private records where appropriate to avoid leaking existence; use `403` where the API convention requires it.

### Operator assignment middleware
- Verify request `assignedOperatorId` equals authenticated Operator ID.
- Never rely on request ID alone.
- Admin may access all requests through separate Admin authorization.

### Validation middleware
- Validate params, query and body with schema.
- Reject unknown or privileged fields where appropriate.
- Never use client values for role, final fee, verified payment state or system-generated IDs.

### Rate-limit middleware
Apply limits to login-adjacent public endpoints, AI chat, uploads and other abuse-prone endpoints. Better Auth should also have appropriate auth protections.

## 5. Example middleware implementation pattern

Illustrative native-driver/Express pseudocode. Adapt claim paths to the real Better Auth JWT payload after inspecting a real development token safely.

```js
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getDb } from "../infrastructure/mongodb/client.js";

const jwks = createRemoteJWKSet(new URL(process.env.BETTER_AUTH_JWKS_URL));

export async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const token = header.slice("Bearer ".length);
    const { payload } = await jwtVerify(token, jwks, {
      issuer: process.env.JWT_ISSUER,
      audience: process.env.JWT_AUDIENCE,
      algorithms: ["RS256"] // Set to the actual configured signing algorithm.
    });

    // Map the verified token's actual stable user ID claim.
    const userId = payload.sub; // Replace only if actual Better Auth token uses another verified claim.
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Invalid authentication token"
      });
    }

    const db = getDb();
    const user = await db.collection("user").findOne(
      { _id: userId },
      { projection: { role: 1, isBlocked: 1, name: 1, email: 1 } }
    );

    if (!user || user.isBlocked) {
      return res.status(401).json({
        success: false,
        message: "Account is unavailable"
      });
    }

    req.user = {
      id: user._id,
      role: user.role,
      name: user.name,
      email: user.email
    };

    next();
  } catch (error) {
    next(error);
  }
}
```

The sample is a pattern, not a drop-in guarantee: Better Auth's user collection ID type, token claims, signing algorithm, issuer and audience must match the actual setup. Do not blindly assume `payload.sub`, `payload.id` or `payload.role`; inspect the real verified token schema and database adapter.

Role middleware:

```js
export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission"
      });
    }

    next();
  };
};
```

Operator assignment check:

```js
export async function requireAssignedOperator(req, res, next) {
  const request = await requestRepository.findById(req.params.requestId);

  if (!request) {
    return res.status(404).json({
      success: false,
      message: "Request not found"
    });
  }

  if (String(request.assignedOperatorId) !== String(req.user.id)) {
    return res.status(403).json({
      success: false,
      message: "This request is not assigned to you"
    });
  }

  req.collectionRequest = request;
  next();
}
```

Use the same database ID type consistently. The service must re-check assignment/current state when writing to avoid time-of-check/time-of-use issues.

## 6. Route protection examples

```js
// Public
router.get("/categories", categoryController.getActive);

// Customer only
router.post(
  "/requests",
  authenticate,
  requireRole("customer"),
  validate(createRequestSchema),
  requestController.create
);

// Admin only
router.post(
  "/admin/categories",
  authenticate,
  requireRole("admin"),
  validate(createCategorySchema),
  categoryController.create
);

// Operator only, with assignment verification
router.patch(
  "/operator/requests/:requestId/collection",
  authenticate,
  requireRole("operator"),
  validate(recordCollectionSchema),
  operatorController.recordCollection
);
```

The controller/service must still verify assignment and request state before mutation. Middleware is not a substitute for business validation.

## 7. Authorization matrix

| Action | Customer | Operator | Admin |
|---|---:|---:|---:|
| Read public active categories/areas | Yes | Yes | Yes |
| Create own collection request | Yes | No | No |
| Read own request | Yes | No | Yes, all |
| Cancel own eligible request | Yes | No | Admin policy |
| Read assigned requests | No | Yes, own assignments | Yes, all |
| Schedule assigned pickup | No | Yes | Admin may manage assignment, not impersonate Operator |
| Record actual collection | No | Yes, assigned only | No routine Operator action |
| Record recycling | No | Yes, assigned only | Read/manage as permitted |
| Create/update category | No | No | Yes |
| Create Operator | No | No | Yes |
| Assign/reassign Operator | No | No | Yes |
| Read platform-wide dashboard | No | No | Yes |
| Read own notifications | Yes | Yes | Yes |

## 8. Common security rules

- Never trust client-supplied role or user ID for ownership.
- Never expose password hashes, auth secrets or provider credentials.
- Restrict CORS to known frontend origins.
- Use HTTPS in production.
- Validate and limit request body sizes.
- Sanitize user-generated text and escape it when rendered.
- Validate uploaded image MIME type, extension and size; do not trust filename alone.
- Apply rate limiting to AI and upload endpoints.
- Verify payment webhook signatures and transaction details.
- Make payment updates idempotent.
- Keep audit fields for important Admin actions.
- Log security events without logging tokens/passwords/payment secrets.
- Test IDOR cases: Customer A must not access Customer B's request; Operator A must not access Operator B's assignment.
