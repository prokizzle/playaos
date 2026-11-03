import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/** SQL LIKE metacharacters are literal user text, not query syntax. */
export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/** Callers trim and omit blank input; normalization uses the database's existing dictionary. */
export function memberNameSearch(column: SQLWrapper, query: string): SQL {
  const name = sql`lower(public.immutable_unaccent(${column}))`;
  const normalizedQuery = sql`lower(public.immutable_unaccent(${query}))`;
  return sql`(strpos(${name}, ${normalizedQuery}) > 0 OR public.word_similarity(${normalizedQuery}, ${name}) > 0.3)`;
}
