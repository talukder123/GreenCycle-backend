import { ObjectId, type Filter } from "mongodb";
import { normalizeRole } from "../../types/auth.js";
import { isTrustedUploadedImageUrl } from "../../utils/image-url.js";
import {
    users,
    type UpdateOwnProfileInput,
    type UserDocument,
    type UserProfile,
} from "./users.model.js";

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const PHONE_PATTERN = /^\+?[0-9\s()-]+$/;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 100;
const IMAGE_MAX_LENGTH = 2048;
const IMAGE_INVALID_MESSAGE =
    "Profile image must be a valid uploaded image URL.";

const PROTECTED_FIELDS = [
    "role",
    "email",
    "emailVerified",
    "password",
    "id",
    "_id",
    "createdAt",
    "updatedAt",
] as const;

const USER_PROFILE_PROJECTION = {
    _id: 1,
    id: 1,
    name: 1,
    email: 1,
    phone: 1,
    image: 1,
    role: 1,
    emailVerified: 1,
    createdAt: 1,
    updatedAt: 1,
} as const;

type UserRecord = UserDocument & { _id?: unknown };

function parseUserId(id: string): ObjectId {
    const trimmed = id.trim();

    if (!OBJECT_ID_PATTERN.test(trimmed)) {
        throw new Error("Invalid user ID");
    }

    return new ObjectId(trimmed);
}

function buildUserIdFilter(userId: string): Filter<UserDocument> {
    const trimmed = userId.trim();
    const orClauses: Record<string, unknown>[] = [{ id: trimmed }];

    if (OBJECT_ID_PATTERN.test(trimmed)) {
        orClauses.push({ _id: new ObjectId(trimmed) });
    } else {
        orClauses.push({ _id: trimmed });
    }

    return { $or: orClauses } as Filter<UserDocument>;
}

function toUserProfile(user: UserRecord): UserProfile {
    const id =
        typeof user.id === "string" && user.id.length > 0
            ? user.id
            : user._id !== undefined && user._id !== null
                ? String(user._id)
                : "";

    return {
        id,
        name: typeof user.name === "string" ? user.name : "",
        email: typeof user.email === "string" ? user.email : "",
        phone: typeof user.phone === "string" ? user.phone : "",
        image: typeof user.image === "string" ? user.image : null,
        role: normalizeRole(user.role),
        emailVerified: Boolean(user.emailVerified),
        createdAt: user.createdAt instanceof Date ? user.createdAt : null,
        updatedAt: user.updatedAt instanceof Date ? user.updatedAt : null,
    };
}

export function validateName(value: unknown): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error("Full name is required.");
    }

    const name = value.trim();

    if (name.length < NAME_MIN_LENGTH || name.length > NAME_MAX_LENGTH) {
        throw new Error("Full name must be between 2 and 100 characters.");
    }

    return name;
}

export function validatePhone(value: unknown): string {
    if (typeof value !== "string") {
        throw new Error("Enter a valid phone number (10-15 digits).");
    }

    const phone = value.trim();
    const digits = phone.replace(/\D/g, "");

    if (
        !phone ||
        !PHONE_PATTERN.test(phone) ||
        digits.length < 10 ||
        digits.length > 15
    ) {
        throw new Error("Enter a valid phone number (10-15 digits).");
    }

    return phone;
}

export function validateImage(
    value: unknown,
    existingImage: string | null = null
): string | null {
    if (value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new Error(IMAGE_INVALID_MESSAGE);
    }

    const image = value.trim();

    if (image.length === 0) {
        return null;
    }

    if (
        existingImage !== null &&
        image === existingImage.trim()
    ) {
        return image;
    }

    if (image.length > IMAGE_MAX_LENGTH) {
        throw new Error("Profile image URL is too long.");
    }

    if (!isTrustedUploadedImageUrl(image)) {
        throw new Error(IMAGE_INVALID_MESSAGE);
    }

    return image;
}

async function findUserProfile(
    filter: Filter<UserDocument>
): Promise<UserProfile> {
    const user = await users.findOne(filter, {
        projection: USER_PROFILE_PROJECTION,
    });

    if (!user) {
        throw new Error("User not found");
    }

    return toUserProfile(user);
}

export async function getOwnProfile(userId: string): Promise<UserProfile> {
    if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new Error("User not found");
    }

    return findUserProfile(buildUserIdFilter(userId));
}

export async function getUserById(userId: string): Promise<UserProfile> {
    const objectId = parseUserId(userId);

    return findUserProfile(buildUserIdFilter(objectId.toHexString()));
}

export async function updateOwnProfile(
    userId: string,
    updateData: UpdateOwnProfileInput
): Promise<UserProfile> {
    if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new Error("User not found");
    }

    if (
        !updateData ||
        typeof updateData !== "object" ||
        Array.isArray(updateData)
    ) {
        throw new Error("No valid fields provided for update");
    }

    const body = updateData as Record<string, unknown>;

    for (const field of PROTECTED_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            throw new Error("Protected account fields cannot be updated");
        }
    }

    const updates: Record<string, unknown> = {};

    if (body.name !== undefined) {
        updates.name = validateName(body.name);
    }

    if (body.phone !== undefined) {
        updates.phone = validatePhone(body.phone);
    }

    if (body.image !== undefined) {
        const existingUser = await users.findOne(buildUserIdFilter(userId), {
            projection: { image: 1 },
        });

        if (!existingUser) {
            throw new Error("User not found");
        }

        const existingImage =
            typeof existingUser.image === "string"
                ? existingUser.image
                : null;

        updates.image = validateImage(body.image, existingImage);
    }

    if (Object.keys(updates).length === 0) {
        throw new Error("No valid fields provided for update");
    }

    updates.updatedAt = new Date();

    const updatedUser = await users.findOneAndUpdate(
        buildUserIdFilter(userId),
        { $set: updates },
        {
            returnDocument: "after",
            projection: USER_PROFILE_PROJECTION,
        }
    );

    if (!updatedUser) {
        throw new Error("User not found");
    }

    return toUserProfile(updatedUser);
}
