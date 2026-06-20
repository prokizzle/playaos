import { ValidationError } from "./errors";

/**
 * Opaque cursor pagination for v1 list endpoints (PLA-779).
 *
 * The cursor currently encodes a numeric offset, but it is kept opaque
 * (base64url with a version marker) so the internal strategy can move to
 * keyset pagination later without changing the public API contract. Endpoints
 * pair `limit` + `cursor` query params with a `{ data, nextCursor }` response
 * envelope (see `PaginatedResponseSchema`).
 *
 * Usage in a route handler:
 *   const offset = decodeCursor(cursor);
 *   const rows = await listX(orgId, { ...filters, limit: limit + 1, offset });
 *   return c.json(paginate(rows, limit, offset), 200);
 */

import { z } from "@hono/zod-openapi";

/** Marker prefix so a future encoding change is detectable and old cursors reject cleanly. */
const OFFSET_PREFIX = "o:";

export function encodeCursor(offset: number): string {
  return Buffer.from(`${OFFSET_PREFIX}${offset}`, "utf8").toString("base64url");
}

/** Decode a cursor to an offset. Missing cursor → 0 (first page). Malformed → 400. */
export function decodeCursor(cursor: string | undefined): number {
  if (cursor === undefined || cursor === "") return 0;
  let decoded: string;
  try {
    decoded = Buffer.from(cursor, "base64url").toString("utf8");
  } catch {
    throw new ValidationError("Invalid pagination cursor");
  }
  if (!decoded.startsWith(OFFSET_PREFIX)) throw new ValidationError("Invalid pagination cursor");
  const offset = Number(decoded.slice(OFFSET_PREFIX.length));
  if (!Number.isInteger(offset) || offset < 0) throw new ValidationError("Invalid pagination cursor");
  return offset;
}

/**
 * Split a result set into a page + the next cursor. `rows` MUST have been
 * fetched with `limit + 1` so we can detect whether another page exists
 * without a separate count query.
 */
export function paginate<T>(rows: T[], limit: number, offset: number): { data: T[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  return {
    data: hasMore ? rows.slice(0, limit) : rows,
    nextCursor: hasMore ? encodeCursor(offset + limit) : null,
  };
}

/** Shared `limit` + `cursor` query params for paginated list routes. */
export const paginationQuery = {
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(50)
    .openapi({ description: "Max rows to return (1-100, default 50)" }),
  cursor: z
    .string()
    .optional()
    .openapi({ description: "Opaque pagination cursor from a previous response's nextCursor" }),
};

/** Wrap an item schema in the `{ data, nextCursor }` envelope used by list endpoints. */
export function paginatedResponse<T extends z.ZodTypeAny>(item: T, name: string) {
  return z
    .object({
      data: z.array(item),
      nextCursor: z
        .string()
        .nullable()
        .openapi({ description: "Cursor for the next page, or null if this is the last page" }),
    })
    .openapi(name);
}
