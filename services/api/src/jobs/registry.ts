import { RETRY_SEND_TIMEOUT_MS } from "@playa-os/portal-data/email/retry-config";
import { processDueRetries } from "@playa-os/portal-data/email/retry-executor";
import { runKitchenBriefing } from "@playa-os/portal-data/email/send-kitchen-briefing";
import { runMemberReminders } from "@playa-os/portal-data/email/send-reminders";
import { runGivebutterReconciliation } from "@playa-os/portal-data/givebutter/reconciliation";
import { runGivebutterWebhookActivities } from "@playa-os/portal-data/givebutter/webhook-activities";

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

  /**
   * Settle delayed Givebutter payments, enqueue refunds, and alert once on unmatched
   * transactions / false refunds / inactive mapped campaigns (PLA-1212). Ships unarmed.
   */
  "givebutter-reconciliation": {
    // Keep provider work inside the 60s route: stop starting orgs/pages at deadlineAt.
    // budgetMs + maxOverrunMs + 10s margin must be <= ROUTE_MAX_DURATION (60s).
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runGivebutterReconciliation({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.itemErrors > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Import failed Givebutter webhook deliveries into webhook_logs and enqueue
   * givebutter_replay (PLA-1213). Ships unarmed — deploy the Edge slug-URL replay
   * fix before arming.
   */
  "givebutter-webhook-activities": {
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runGivebutterWebhookActivities({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Per-camp weekly member reminder emails (PLA-1214). Ships unarmed.
   * Per-type toggles default off; reminder_sends ledger prevents re-sends in the same ISO week.
   */
  "member-reminders": {
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runMemberReminders({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.typeErrors > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Per-camp AI kitchen prep briefing email (PLA-1215). Ships unarmed.
   * Opt-in + recipient replace KITCHEN_LEAD_EMAIL; ledger claims before the AI call.
   */
  "kitchen-briefing": {
    // AI + email must fit the 60s route: stop starting orgs at deadlineAt.
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runKitchenBriefing({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },
} satisfies Record<string, ScheduledJob>;

export type ScheduledJobName = keyof typeof scheduledJobs;

/** Own-property lookup, so names like `constructor` don't resolve to prototype members. */
export function getScheduledJob(name: string): ScheduledJob | undefined {
  return Object.hasOwn(scheduledJobs, name) ? scheduledJobs[name as ScheduledJobName] : undefined;
}
