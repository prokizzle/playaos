import { RETRY_SEND_TIMEOUT_MS } from "@playa-os/portal-data/email/retry-config";
import { processDueRetries } from "@playa-os/portal-data/email/retry-executor";

/**
 * Node jobs pg_cron can invoke through `POST /api/internal/jobs/:job` (PLA-1185,
 * ADR-089). This registry is the only thing the route dispatches to.
 *
 * Job names must match the SQL guard in `_invoke_scheduled_job()`:
 * `^[a-z][a-z0-9-]{1,62}$`.
 */

export interface ScheduledJobContext {
  /** Epoch ms. Stop starting new work once `Date.now()` passes this. */
  deadlineAt: number;
}

export interface ScheduledJobResult {
  status: "success" | "partial";
  stats: Record<string, unknown>;
}

export interface ScheduledJob {
  /** Time the job may spend starting new work: `deadlineAt` is the run's start plus this. */
  budgetMs: number;
  /**
   * How far past `deadlineAt` the last piece of work, started just before it, can run.
   * `budgetMs + maxOverrunMs`, plus margin for cold start and database writes, must fit in the
   * route's `maxDuration`, or Vercel kills the run mid-send (`routes/internal/jobs.test.ts`).
   */
  maxOverrunMs: number;
  run(ctx: ScheduledJobContext): Promise<ScheduledJobResult>;
}

export const scheduledJobs = {
  /**
   * No-op for the arming probe: proves key, routing and ledger work end to end.
   * It must never send anything.
   */
  ping: {
    budgetMs: 1_000,
    maxOverrunMs: 0,
    run: async () => ({ status: "success", stats: {} }),
  },

  /**
   * Re-sends due `email_retries` rows for every camp, each through its own provider and sender.
   * The executor stops starting rows at `deadlineAt` and caps each send at `RETRY_SEND_TIMEOUT_MS`,
   * so a run is 30 s of rows plus at most one capped send.
   */
  "email-retry": {
    budgetMs: 30_000,
    maxOverrunMs: RETRY_SEND_TIMEOUT_MS,
    run: async ({ deadlineAt }) => {
      const { attempted, moreDue } = await processDueRetries(undefined, { deadlineAt });
      return { status: moreDue ? "partial" : "success", stats: { attempted, moreDue } };
    },
  },
} satisfies Record<string, ScheduledJob>;

export type ScheduledJobName = keyof typeof scheduledJobs;

/** Own-property lookup, so names like `constructor` don't resolve to prototype members. */
export function getScheduledJob(name: string): ScheduledJob | undefined {
  return Object.hasOwn(scheduledJobs, name) ? scheduledJobs[name as ScheduledJobName] : undefined;
}
