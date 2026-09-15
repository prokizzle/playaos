import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Scheduled job run ledger — prefer `@playa-os/db/schema/scheduled-jobs`.
 * Migration: `supabase/migrations/20260914030000_pla1185_scheduled_job_path.sql` (PLA-1185, ADR-089).
 *
 * Hand-maintained domain module (ADR-064). `pnpm db:pull` writes into `schema.ts`, so re-home
 * this table here after a pull. Read and written through `scheduled-job-runs.ts`.
 */
export const scheduledJobRuns = pgTable(
  "scheduled_job_runs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    job: text().notNull(),
    invocationId: uuid("invocation_id"),
    status: text().default("running").notNull(),
    stats: jsonb().default({}).notNull(),
    error: text(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    uniqueIndex("scheduled_job_runs_one_running_per_job")
      .using("btree", table.job)
      .where(sql`status = 'running'::text`),
    index("idx_scheduled_job_runs_job_started").using("btree", table.job, table.startedAt.desc()),
    check("scheduled_job_runs_job_check", sql`job ~ '^[a-z][a-z0-9-]{1,62}$'::text`),
    check(
      "scheduled_job_runs_status_check",
      sql`status = ANY (ARRAY['running'::text, 'success'::text, 'partial'::text, 'failed'::text])`,
    ),
    check("scheduled_job_runs_finished_check", sql`(status = 'running'::text) = (finished_at IS NULL)`),
  ],
).enableRLS();
