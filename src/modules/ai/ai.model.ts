export const MAX_AI_MESSAGE_LENGTH = 2000;

export const MAX_AI_HISTORY_MESSAGES = 20;

export const MAX_AI_TOTAL_CONTENT_LENGTH = 16000;

export const MAX_AI_REQUEST_BYTES = 32 * 1024;

export const AI_REQUEST_TIMEOUT_MS = 30000;

export type AiTestInput = {
    message: string;
};

export type AiTestResult = {
    response: string;
};

export type AiChatRole = "user" | "assistant";

export type AiChatMessage = {
    role: AiChatRole;
    content: string;
};

export type AiChatInput = {
    messages: AiChatMessage[];
};

export type AiChatResult = AiTestResult;

export type AiPublicCategoryContext = {
    name: string;
    description: string;
    acceptedWaste: string[];
    pricePerKg: number | null;
};

export type AiPublicAreaContext = {
    name: string;
    city: string;
    description: string;
};

export type AiPublicContext = {
    categories: AiPublicCategoryContext[];
    areas: AiPublicAreaContext[];
};
