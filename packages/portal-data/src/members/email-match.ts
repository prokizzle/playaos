import type { Column, SQL } from "drizzle-orm";
import { eq, sql } from "drizzle-orm";

import { gmailLocalKey } from "./canonical-email";

/** Outcome of resolving one person from an inbound email address. */
export type EmailMatch<T> = { kind: "match"; row: T } | { kind: "none" } | { kind: "ambiguous"; candidates: number };

/**
 * SQL condition: `column` holds a Gmail address whose dot-free local part equals
 * `localKey`. Mirrors `gmailLocalKey` exactly: trim, lowercase, a non-empty local part
 * before the FIRST `@`, and a domain that is everything after it. The domain must be
 * the whole remainder, not `split_part(…, 2)`: for a malformed stored address like
 * `name@gmail.com@invalid` the second part is `gmail.com`, which would attribute a
 * payment to a row `gmailLocalKey` itself refuses to treat as Gmail (#1954 review).
 * The `::text` cast keeps citext's case-insensitive `replace` overload out of it.
 */
export function gmailVariantOf(column: Column, localKey: string): SQL {
  const address = sql`lower(btrim(${column}::text))`;
  return sql`(strpos(${address}, '@') > 1 and substr(${address}, strpos(${address}, '@') + 1) in ('gmail.com', 'googlemail.com') and replace(split_part(${address}, '@', 1), '.', '') = ${localKey})`;
}

function pick<T>(rows: T[]): EmailMatch<T> {
  const [only, ...rest] = rows;
  if (only === undefined) return { kind: "none" };
  if (rest.length > 0) return { kind: "ambiguous", candidates: rows.length };
  return { kind: "match", row: only };
}

/**
 * Resolve the row an inbound email belongs to (PLA-1186, WAFW-462).
 *
 * An exact (citext) match is tried first and wins outright, so every address that
 * matched before this change still resolves the same way. Only when nothing matches
 * exactly is a Gmail address retried by its dot-insensitive identity — the case that
 * minted phantom profiles for `first.last@gmail.com` payers whose account is
 * `firstlast@gmail.com`.
 *
 * More than one candidate at either step is `ambiguous`: callers must refuse to
 * attribute rather than pick one, because a wrong pick silently credits a payment to
 * someone else.
 *
 * `lookup` runs the caller's query with the email condition ANDed into its own
 * scoping (org filter, columns, transaction).
 */
export async function matchByEmail<T>(
  email: string,
  column: Column,
  lookup: (condition: SQL) => Promise<T[]>,
): Promise<EmailMatch<T>> {
  const exact = await lookup(eq(column, email));
  if (exact.length > 0) return pick(exact);

  const localKey = gmailLocalKey(email);
  if (localKey === null) return { kind: "none" };
  return pick(await lookup(gmailVariantOf(column, localKey)));
}
