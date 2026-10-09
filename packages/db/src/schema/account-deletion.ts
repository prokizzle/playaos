import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** Service-only marker, deliberately without an Auth FK so failed cleanup can be retried. */
export const accountDeletions = pgTable(
  "account_deletions",
  {
    supabaseUserId: uuid("supabase_user_id").primaryKey().notNull(),
    profileIds: uuid("profile_ids").array().default(sql`ARRAY[]::uuid[]`).notNull(),
    status: text().default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("account_deletions_status_check", sql`${table.status} IN ('pending', 'auth_pending', 'completed')`),
  ],
).enableRLS();
