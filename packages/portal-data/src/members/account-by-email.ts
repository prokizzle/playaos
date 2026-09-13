import type { DbSchema } from "@playa-os/db/client";
import { globalAccounts } from "@playa-os/db/schema";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";

import { type EmailMatch, matchByEmail } from "./email-match";

export interface AccountByEmail {
  id: string;
  email: string | null;
}

/**
 * Resolve the Supabase auth account an inbound email belongs to, via the
 * `global_accounts` mirror, with the exact-then-Gmail-canonical policy of
 * `matchByEmail`. Email is not unique on `global_accounts` (PLA-842), so two
 * candidates are reported as ambiguous rather than picked between.
 *
 * Accepts the root client or a transaction, so a caller holding a lock can resolve on
 * its own connection instead of borrowing a second one from the pool.
 */
export function matchGlobalAccountByEmail(
  db: PgDatabase<PostgresJsQueryResultHKT, DbSchema>,
  email: string,
): Promise<EmailMatch<AccountByEmail>> {
  return matchByEmail(email, globalAccounts.email, (condition) =>
    db.select({ id: globalAccounts.id, email: globalAccounts.email }).from(globalAccounts).where(condition).limit(2),
  );
}
