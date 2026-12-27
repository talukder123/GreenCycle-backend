import type { Request, Response } from "express";
import * as aiService from "./ai.service.js";
import { AiError } from "./ai.service.js";
import type {
    AiChatInput,
    AiChatResult,
    AiTestInput,
    AiTestResult,
} from "./ai.model.js";

async function runAiGeneration(
    res: Response,
    generate: () => Promise<AiTestResult | AiChatResult>
): Promise<void> {
    try {
        const result = await generate();

        res.status(200).json({
            success: true,
            message: "AI response generated successfully",
            data: result,
        });
    } catch (error) {
        if (error instanceof AiError) {
            res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
            return;
        }

        console.error("AI endpoint failed:", {
            name: error instanceof Error ? error.name : "Unknown",
        });

        res.status(500).json({
            success: false,
            message: "Failed to generate AI response",
        });
    }
}

export async function testAiAssistant(
    req: Request<Record<string, never>, unknown, AiTestInput>,
    res: Response
): Promise<void> {
    await runAiGeneration(res, () =>
        aiService.generatePublicAssistantResponse(req.body)
    );
}

export async function chatWithAiAssistant(
    req: Request<Record<string, never>, unknown, AiChatInput>,
    res: Response
): Promise<void> {
    await runAiGeneration(res, () =>
        aiService.generateChatResponse(req.body)
    );
}
