export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 10;
export const MAX_PAGE_LIMIT = 50;

export type PaginationParams = {
    page: number;
    limit: number;
};

export type PaginatedResult<T> = {
    items: T[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
};

export function normalizeQuery(rawQuery: unknown): Record<string, unknown> {
    return rawQuery &&
        typeof rawQuery === "object" &&
        !Array.isArray(rawQuery)
        ? (rawQuery as Record<string, unknown>)
        : {};
}

export function parsePagination(rawQuery: unknown): PaginationParams {
    const query = normalizeQuery(rawQuery);
    const rawPage = query.page;
    const rawLimit = query.limit;
    let page = DEFAULT_PAGE;
    let limit = DEFAULT_LIMIT;

    if (rawPage !== undefined && rawPage !== "") {
        if (typeof rawPage !== "string" || !/^\d+$/.test(rawPage)) {
            throw new Error("Invalid page number");
        }

        page = Number(rawPage);

        if (!Number.isSafeInteger(page) || page < 1) {
            throw new Error("Invalid page number");
        }
    }

    if (rawLimit !== undefined && rawLimit !== "") {
        if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
            throw new Error("Limit must be between 1 and 50");
        }

        limit = Number(rawLimit);

        if (
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > MAX_PAGE_LIMIT
        ) {
            throw new Error("Limit must be between 1 and 50");
        }
    }

    if (!Number.isSafeInteger((page - 1) * limit)) {
        throw new Error("Invalid page number");
    }

    return { page, limit };
}

export function buildPaginationResult<T>(
    items: T[],
    page: number,
    limit: number,
    totalItems: number
): PaginatedResult<T> {
    return {
        items,
        page,
        limit,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
    };
}
