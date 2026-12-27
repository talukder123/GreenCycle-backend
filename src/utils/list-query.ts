import type { Filter } from "mongodb";

export const MAX_SEARCH_LENGTH = 100;

export type ListQuery = Record<string, unknown>;
export type SortOrder = 1 | -1;
export type ActiveStatusFilter = "active" | "inactive";

export function normalizeListQuery(rawQuery: unknown): ListQuery {
    return rawQuery &&
        typeof rawQuery === "object" &&
        !Array.isArray(rawQuery)
        ? (rawQuery as ListQuery)
        : {};
}

export function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function getSearchTerm(query: ListQuery): string | null {
    const rawSearch = query.search;

    if (rawSearch === undefined || rawSearch === "") {
        return null;
    }

    if (typeof rawSearch !== "string") {
        throw new Error("Invalid search filter");
    }

    const search = rawSearch.trim();

    if (search.length > MAX_SEARCH_LENGTH) {
        throw new Error("Search term is too long");
    }

    return search.length > 0 ? search : null;
}

export function parseSort(
    query: ListQuery,
    fieldMap: Record<string, string>,
    defaultField: string,
    defaultOrder: SortOrder
): { sortField: string; sortOrder: SortOrder } {
    const rawSortBy = query.sortBy;
    let sortField = defaultField;

    if (rawSortBy !== undefined && rawSortBy !== "") {
        if (typeof rawSortBy !== "string") {
            throw new Error("Invalid sort field");
        }

        const mappedField = fieldMap[rawSortBy];

        if (typeof mappedField !== "string") {
            throw new Error("Invalid sort field");
        }

        sortField = mappedField;
    }

    const rawSortOrder = query.sortOrder;
    let sortOrder: SortOrder = defaultOrder;

    if (rawSortOrder !== undefined && rawSortOrder !== "") {
        if (rawSortOrder === "asc") {
            sortOrder = 1;
        } else if (rawSortOrder === "desc") {
            sortOrder = -1;
        } else {
            throw new Error("Invalid sort order");
        }
    }

    return { sortField, sortOrder };
}

export function parseQueryEnum<T extends string>(
    query: ListQuery,
    key: string,
    allowed: readonly T[],
    message: string
): T | null {
    const rawValue = query[key];

    if (rawValue === undefined || rawValue === "") {
        return null;
    }

    if (
        typeof rawValue !== "string" ||
        !(allowed as readonly string[]).includes(rawValue)
    ) {
        throw new Error(message);
    }

    return rawValue as T;
}

export function parseActiveStatusFilter(
    query: ListQuery,
    message = "Invalid status filter"
): ActiveStatusFilter | null {
    const status = parseQueryEnum(
        query,
        "status",
        ["active", "inactive"] as const,
        message
    );
    const rawIsActive = query.isActive;
    let isActiveStatus: ActiveStatusFilter | null = null;

    if (rawIsActive !== undefined && rawIsActive !== "") {
        if (rawIsActive === true || rawIsActive === "true") {
            isActiveStatus = "active";
        } else if (rawIsActive === false || rawIsActive === "false") {
            isActiveStatus = "inactive";
        } else {
            throw new Error(message);
        }
    }

    if (
        status !== null &&
        isActiveStatus !== null &&
        status !== isActiveStatus
    ) {
        throw new Error(message);
    }

    return status ?? isActiveStatus;
}

export function buildSearchOrFilter<T>(
    search: string,
    fields: readonly string[],
    extraClauses: Filter<T>[] = []
): Filter<T> {
    const escapedSearch = escapeRegExp(search);
    const clauses: Filter<T>[] = fields.map(
        (field) =>
            ({
                [field]: {
                    $regex: escapedSearch,
                    $options: "i",
                },
            }) as Filter<T>
    );

    clauses.push(...extraClauses);

    return { $or: clauses } as Filter<T>;
}

export function combineFilters<T>(conditions: Filter<T>[]): Filter<T> {
    if (conditions.length === 0) {
        return {} as Filter<T>;
    }

    if (conditions.length === 1) {
        return conditions[0]!;
    }

    return { $and: conditions } as Filter<T>;
}
