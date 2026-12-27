import type { ObjectId } from "mongodb";
import type {
    ItemProcessingStatus,
    RequestDocument,
} from "../requests/requests.model.js";

export const RECYCLING_WEIGHT_PRECISION = 3;
export const MAX_RECYCLING_WEIGHT_KG = 10000;
export const RECYCLING_PROCESSING_STATUSES: readonly ItemProcessingStatus[] = [
    "PENDING",
    "PROCESSED",
];

export type RecyclingRequest = RequestDocument;

export type RecyclingItemInput = {
    categoryId: string;
    recyclableWeightKg: number;
    nonRecyclableWeightKg: number;
    recyclingCentre?: string | null;
    recyclingCenterId?: string | null;
    processingNotes?: string | null;
};

export type SaveRecyclingInput = {
    items: RecyclingItemInput[];
};

export type NormalizedRecyclingItem = {
    categoryId: ObjectId;
    recyclableWeightKg: number;
    nonRecyclableWeightKg: number;
    recyclingCentre: string | null;
    recyclingCenterId: ObjectId | null;
    processingNotes: string | null;
};
