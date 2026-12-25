import type { Collection, ObjectId } from "mongodb";
import { db } from "../../config/database.js";
import type { UserRole } from "../../types/auth.js";

export interface UserDocument {
    _id?: ObjectId | string;
    id?: string;
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    image?: string | null;
    emailVerified?: boolean;
    role?: string | null;
    createdAt?: Date;
    updatedAt?: Date;
}

export interface UserProfile {
    id: string;
    name: string;
    email: string;
    phone: string;
    image: string | null;
    role: UserRole;
    emailVerified: boolean;
    createdAt: Date | null;
    updatedAt: Date | null;
}

export type UpdateOwnProfileInput = {
    name?: string;
    phone?: string;
    image?: string | null;
};

export const users: Collection<UserDocument> = db.collection<UserDocument>("user");
