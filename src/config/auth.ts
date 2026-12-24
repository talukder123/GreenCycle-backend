import "dotenv/config";
import { createRemoteJWKSet } from "jose";

const DEFAULT_AUTH_URL = "http://localhost:3000";

function normalizeBaseUrl(value: string): string {
    return value.trim().replace(/\/+$/, "");
}

export const BETTER_AUTH_URL = normalizeBaseUrl(
    process.env.BETTER_AUTH_URL || DEFAULT_AUTH_URL
);

export const JWKS_URL = `${BETTER_AUTH_URL}/api/auth/jwks`;

export const JWT_ISSUER = process.env.JWT_ISSUER || "greencycle-auth";

export const JWT_AUDIENCE = process.env.JWT_AUDIENCE || "greencycle-api";

export const JWT_ALGORITHMS = ["EdDSA"] as const;

export const jwks = createRemoteJWKSet(new URL(JWKS_URL));
