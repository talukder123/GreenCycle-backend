import { Router, type RequestHandler } from "express";
import {
    chatWithAiAssistant,
    testAiAssistant,
} from "./ai.controller.js";
import { MAX_AI_REQUEST_BYTES } from "./ai.model.js";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

type RateLimitEntry = {
    count: number;
    resetAt: number;
};

const rateLimitEntries = new Map<string, RateLimitEntry>();
let lastCleanupAt = 0;

const aiRateLimitMiddleware: RequestHandler = (
    req,
    res,
    next
) => {
    const now = Date.now();

    if (now - lastCleanupAt >= RATE_LIMIT_WINDOW_MS) {
        for (const [key, entry] of rateLimitEntries) {
            if (entry.resetAt <= now) {
                rateLimitEntries.delete(key);
            }
        }
        lastCleanupAt = now;
    }

    const clientKey =
        req.ip || req.socket.remoteAddress || "unknown";
    const existingEntry = rateLimitEntries.get(clientKey);

    if (
        !existingEntry ||
        existingEntry.resetAt <= now
    ) {
        rateLimitEntries.set(clientKey, {
            count: 1,
            resetAt: now + RATE_LIMIT_WINDOW_MS,
        });
        next();
        return;
    }

    if (existingEntry.count >= RATE_LIMIT_MAX_REQUESTS) {
        const retryAfterSeconds = Math.max(
            1,
            Math.ceil((existingEntry.resetAt - now) / 1000)
        );

        res.setHeader("Retry-After", String(retryAfterSeconds));
        res.status(429).json({
            success: false,
            message: "Too many AI requests. Please try again later.",
        });
        return;
    }

    existingEntry.count += 1;
    next();
};

const aiPayloadLimitMiddleware: RequestHandler = (
    req,
    res,
    next
) => {
    const rawContentLength = req.headers["content-length"];

    if (typeof rawContentLength === "string") {
        const contentLength = Number(rawContentLength);

        if (
            Number.isFinite(contentLength) &&
            contentLength > MAX_AI_REQUEST_BYTES
        ) {
            res.status(413).json({
                success: false,
                message: "Request payload is too large.",
            });
            return;
        }
    }

    next();
};

const aiRouter = Router();

aiRouter.use(aiRateLimitMiddleware);
aiRouter.use(aiPayloadLimitMiddleware);
aiRouter.post("/test", testAiAssistant);
aiRouter.post("/chat", chatWithAiAssistant);

export default aiRouter;
