import type { NextFunction, Request, RequestHandler, Response } from "express";
import { errors, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import {
    JWT_ALGORITHMS,
    JWT_AUDIENCE,
    JWT_ISSUER,
    jwks,
} from "../config/auth.js";
import { db } from "../config/database.js";
import {
    normalizeRole,
    type AuthenticatedUser,
    type UserRole,
} from "../types/auth.js";

type UserDocument = {
    _id?: unknown;
    id?: unknown;
    name?: unknown;
    email?: unknown;
    role?: unknown;
    isBlocked?: unknown;
};

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

function sendUnauthorized(res: Response, message: string): void {
    res.status(401).json({
        success: false,
        message,
    });
}

function sendAuthUnavailable(res: Response): void {
    res.status(503).json({
        success: false,
        message: "Authentication service is temporarily unavailable.",
    });
}

async function findUserById(userId: string): Promise<UserDocument | null> {
    const orClauses: Record<string, unknown>[] = [{ id: userId }];

    if (OBJECT_ID_PATTERN.test(userId)) {
        orClauses.push({ _id: new ObjectId(userId) });
    } else {
        orClauses.push({ _id: userId });
    }

    return db.collection<UserDocument>("user").findOne({ $or: orClauses });
}

function isTokenVerificationError(error: unknown): boolean {
    return (
        error instanceof errors.JWTExpired ||
        error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTInvalid ||
        error instanceof errors.JWSSignatureVerificationFailed ||
        error instanceof errors.JWSInvalid ||
        error instanceof errors.JOSEAlgNotAllowed ||
        error instanceof errors.JWKSNoMatchingKey
    );
}

function toAuthenticatedUser(user: UserDocument): AuthenticatedUser {
    const id =
        typeof user.id === "string"
            ? user.id
            : user._id !== undefined && user._id !== null
                ? String(user._id)
                : "";

    return {
        id,
        name: typeof user.name === "string" ? user.name : "",
        email: typeof user.email === "string" ? user.email : "",
        role: normalizeRole(user.role),
    };
}

export const authenticate: RequestHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    const authorization = req.headers.authorization;
    const match =
        typeof authorization === "string"
            ? BEARER_PATTERN.exec(authorization.trim())
            : null;
    const token = match?.[1];

    if (!token) {
        sendUnauthorized(
            res,
            "Authentication is required. Provide a Bearer token."
        );
        return;
    }

    let subject: string | undefined;

    try {
        const { payload } = await jwtVerify(token, jwks, {
            issuer: JWT_ISSUER,
            audience: JWT_AUDIENCE,
            algorithms: [...JWT_ALGORITHMS],
        });

        if (typeof payload.sub === "string" && payload.sub.length > 0) {
            subject = payload.sub;
        }
    } catch (error) {
        if (isTokenVerificationError(error)) {
            sendUnauthorized(res, "Invalid or expired authentication token.");
            return;
        }

        console.error("JWT verification failed:", error);
        sendAuthUnavailable(res);
        return;
    }

    if (!subject) {
        sendUnauthorized(res, "Invalid authentication token.");
        return;
    }

    try {
        const user = await findUserById(subject);

        if (!user) {
            sendUnauthorized(res, "User account no longer exists.");
            return;
        }

        if (user.isBlocked) {
            sendUnauthorized(res, "Account is unavailable.");
            return;
        }

        req.user = toAuthenticatedUser(user);
        next();
    } catch (error) {
        console.error("Failed to load authenticated user:", error);
        sendAuthUnavailable(res);
    }
};

export function authorize(...allowedRoles: UserRole[]): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
        if (!req.user) {
            sendUnauthorized(res, "Authentication is required.");
            return;
        }

        if (
            allowedRoles.length > 0 &&
            !allowedRoles.includes(req.user.role)
        ) {
            res.status(403).json({
                success: false,
                message: "You do not have permission to perform this action.",
            });
            return;
        }

        next();
    };
}
