import { customType } from "drizzle-orm/pg-core";

/**
 * `tsvector` (Postgres full-text search) custom type.
 *
 * Drizzle-kit doesn't recognize Postgres `tsvector` natively. Use this helper
 * with `.generatedAlwaysAs(sql\`…\`)` for a stored, generated search column
 * (Drizzle's official generated-column FTS pattern). Query it with raw SQL via
 * the `@@` operator + `websearch_to_tsquery` (kept in a query helper).
 */
export const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});
