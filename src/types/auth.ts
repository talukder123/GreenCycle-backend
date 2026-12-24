export const USER_ROLES = ["customer", "operator", "admin"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export type AuthenticatedUser = {
    id: string;
    name: string;
    email: string;
    role: UserRole;
};

export function normalizeRole(value: unknown): UserRole {
    if (
        typeof value === "string" &&
        (USER_ROLES as readonly string[]).includes(value)
    ) {
        return value as UserRole;
    }

    return "customer";
}
