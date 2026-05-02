import { customType } from "drizzle-orm/pg-core";

/**
 * `citext` (case-insensitive text) custom type.
 *
 * Drizzle-kit doesn't recognize Postgres `citext` natively — `pnpm db:pull`
 * emits `unknown("email")` with a "failed to parse" TODO. Use this helper
 * instead so the column types stay `string` in TypeScript while the DB
 * compares case-insensitively.
 *
 * Enabled in migration `20260502232721_enable_citext_for_emails.sql`.
 */
export const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});
