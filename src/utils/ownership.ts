import type { AuthenticatedUser, UserRole } from "../types/auth.js";

export function isResourceOwner(ownerId: unknown, userId: string): boolean {
    if (ownerId === null || ownerId === undefined) {
        return false;
    }

    return String(ownerId) === userId;
}

export function canAccessOwnedResource(
    ownerId: unknown,
    user: AuthenticatedUser,
    privilegedRoles: readonly UserRole[] = ["admin"]
): boolean {
    return privilegedRoles.includes(user.role) || isResourceOwner(ownerId, user.id);
}
