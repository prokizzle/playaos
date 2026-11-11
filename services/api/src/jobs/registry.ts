import { processBroadcastPreparation } from "@playa-os/portal-data/email/broadcast-preparation";
import { processApplicationReplyForwards } from "@playa-os/portal-data/email/receiving/forward";
import { RETRY_SEND_TIMEOUT_MS } from "@playa-os/portal-data/email/retry-config";
import { processDueRetries } from "@playa-os/portal-data/email/retry-executor";
import { runKitchenBriefing } from "@playa-os/portal-data/email/send-kitchen-briefing";
import { runMemberReminders } from "@playa-os/portal-data/email/send-reminders";
import { runGivebutterReconciliation } from "@playa-os/portal-data/givebutter/reconciliation";
import { runGivebutterWebhookActivities } from "@playa-os/portal-data/givebutter/webhook-activities";
import { runGoogleTokenHealth } from "@playa-os/portal-data/google/token-health";
import { runProfilePhotoSweep } from "@playa-os/portal-data/members/profile-photo-sweep";
import {
  runApplicationAuditAlerts,
  runScheduledJobRunAlerts,
  runWebhookAlerts,
} from "@playa-os/portal-data/ops/cron-alerts";

import { captureMessage } from "../lib/sentry";
import { runGivebutterCatalogSync, runGivebutterTierDriftCheck } from "./givebutter-catalog";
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
  /** Only the queue-backed broadcast job accepts a targeted payload. */
  target?: { orgId: string; broadcastId: string };
}

export interface ScheduledJobResult {
  status: "success" | "partial";
  stats: Record<string, unknown>;
}

export interface ScheduledJob {
  /**
   * Whether the job may run on a demo deployment (`PLAYAOS_DEMO_MODE=1`). Only jobs that
   * reach no provider or customer endpoint (Sentry excepted) are demo-safe; the route skips
   * every other job there. Required, so each new job makes the call explicitly.
   */
  demoSafe: boolean;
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
  "application-reply-forwards": {
    demoSafe: false,
    budgetMs: 25_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await processApplicationReplyForwards({ deadlineAt });
      return {
        status: stats.moreDue || stats.uncertain > 0 || stats.blocked > 0 ? "partial" : "success",
        stats: { ...stats },
      };
    },
  },
  /**
   * No-op for the arming probe: proves key, routing and ledger work end to end.
   * It must never send anything.
   */
  ping: {
    demoSafe: true,
    budgetMs: 1_000,
    maxOverrunMs: 0,
    run: async () => ({ status: "success", stats: {} }),
  },

  "broadcast-preparation": {
    // processBroadcastPreparation has its own DB-only demo branch: it marks the broadcast failed
    // without reaching a provider. Skipping it here would loop the queue consumer through deferrals.
    demoSafe: true,
    budgetMs: 30_000,
    maxOverrunMs: 10_000,
    run: async ({ deadlineAt, target }) => {
      if (!target) throw new Error("Broadcast job target is required");
      const result = await processBroadcastPreparation({ ...target, deadlineAt });
      return { status: result.done ? "success" : "partial", stats: { ...result } };
    },
  },

  /**
   * Re-sends due `email_retries` rows for every camp, each through its own provider and sender.
   * The executor stops starting rows at `deadlineAt` and caps each send at `RETRY_SEND_TIMEOUT_MS`,
   * so a run is 30 s of rows plus at most one capped send.
   */
  "email-retry": {
    demoSafe: false,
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
    demoSafe: false,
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
    demoSafe: false,
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runGivebutterWebhookActivities({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Refresh each camp's cached Givebutter campaign/item catalog (Waffles `givebutter-catalog-sync`).
   * Ships unarmed: its `cron_givebutter_catalog_sync()` invoker exists (20261007130010) but is not scheduled.
   */
  "givebutter-catalog-sync": {
    demoSafe: false,
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runGivebutterCatalogSync({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Warn when a camp's Base Dues tier points at an inactive or missing campaign/item, or the
   * catalog is over 48h stale (Waffles `givebutter-tier-drift-check`). One Sentry issue per camp
   * and drift kind. Ships unarmed: invoker `cron_givebutter_tier_drift_check()` exists but is not scheduled.
   */
  "givebutter-tier-drift-check": {
    demoSafe: false,
    budgetMs: 15_000,
    maxOverrunMs: 5_000,
    run: async ({ deadlineAt }) => {
      const { findings, ...stats } = await runGivebutterTierDriftCheck({ deadlineAt });
      for (const finding of findings) {
        captureMessage(finding.message, {
          level: "warning",
          tags: { area: "cron", job: "givebutter-tier-drift-check", orgId: finding.orgId, kind: finding.kind },
          // One issue per event (or the annual tier), so two drifting events of a year never merge.
          fingerprint: ["cron-givebutter-tier-drift", finding.orgId, finding.eventId ?? "annual", finding.kind],
          extra: {
            year: finding.year,
            eventId: finding.eventId,
            campaignId: finding.campaignId,
            itemId: finding.itemId,
          },
        });
      }
      const partial = stats.orgErrors > 0 || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats, findings: findings.length } };
    },
  },

  /**
   * Per-camp weekly member reminder emails (PLA-1214). Ships unarmed.
   * Fans out over open published events; per-type toggles default off; the reminder_sends
   * ledger prevents re-sends per (event, type, profile, ISO week) (playa-0i3qp.11.4.4).
   */
  "member-reminders": {
    demoSafe: false,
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
   * Opt-in + recipient replace KITCHEN_LEAD_EMAIL; one briefing per event covering its local
   * date, and the ledger claims (event, date) before the AI call (playa-0i3qp.11.4.4).
   */
  "kitchen-briefing": {
    // AI + email must fit the 60s route: stop starting orgs at deadlineAt.
    demoSafe: false,
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runKitchenBriefing({ deadlineAt });
      const partial = stats.orgErrors > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Refresh admin Google Calendar tokens expiring within 48h; email the owner on
   * failure or for 48h–7d warnings (PLA-1216). Ships unarmed. Parity scope is
   * admin_google_tokens only (org_google_connections is out of scope).
   */
  "google-token-health": {
    demoSafe: false,
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runGoogleTokenHealth({ deadlineAt });
      const partial = stats.failed > 0 || stats.truncated || stats.deadlineHit || stats.refreshDeferred > 0;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Delete profile-photo objects no `profiles.profile_photo_path` references — abandoned
   * presigned uploads (PLA-1277). Ships unarmed. Needs the Storage API, so it runs on the
   * Node path (ADR-089) rather than as SQL over `storage.objects`.
   */
  "profile-photo-sweep": {
    demoSafe: true,
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runProfilePhotoSweep({ deadlineAt });
      const partial = stats.failed > 0 || stats.truncated || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Application-audit digest emails to camp admins (PLA-1218). Soft-dispatched from
   * cron_application_audit() when Vault is armed; SQL still RAISE WARNING either way.
   */
  "application-audit": {
    demoSafe: false,
    budgetMs: 30_000,
    maxOverrunMs: 20_000,
    run: async ({ deadlineAt }) => {
      const stats = await runApplicationAuditAlerts({ deadlineAt });
      const partial = stats.emailErrors > 0 || stats.deadlineHit;
      return { status: partial ? "partial" : "success", stats: { ...stats } };
    },
  },

  /**
   * Webhook failure alerts → Sentry one issue per camp+provider (PLA-1218 / Waffles parity).
   * Soft-dispatched from cron_webhook_alerts() when Vault is armed.
   */
  "webhook-alerts": {
    demoSafe: true,
    budgetMs: 15_000,
    maxOverrunMs: 5_000,
    run: async ({ deadlineAt }) => {
      const stats = await runWebhookAlerts({ deadlineAt });
      for (const bucket of stats.buckets) {
        captureMessage(bucket.message, {
          level: "warning",
          tags: {
            area: "cron",
            job: "webhook-alerts",
            orgId: bucket.orgId,
            provider: bucket.provider,
          },
          fingerprint: ["cron-webhook-alerts", bucket.orgId, bucket.provider],
          extra: { slug: bucket.slug, failures: bucket.failures },
        });
      }
      return {
        status: stats.deadlineHit ? "partial" : "success",
        stats: { buckets: stats.buckets.length, failureTotal: stats.failureTotal, deadlineHit: stats.deadlineHit },
      };
    },
  },

  /**
   * scheduled_job_runs failures/orphans → Sentry (PLA-1218). Soft-dispatched from
   * cron_scheduled_job_alerts() when Vault is armed; SQL WARNINGs stay.
   */
  "scheduled-job-alerts": {
    demoSafe: true,
    budgetMs: 15_000,
    maxOverrunMs: 5_000,
    run: async ({ deadlineAt }) => {
      const stats = await runScheduledJobRunAlerts({ deadlineAt });
      for (const finding of stats.findings) {
        captureMessage(finding.message, {
          level: "warning",
          tags: { area: "cron", job: "scheduled-job-alerts", kind: finding.kind, scheduledJob: finding.job },
          fingerprint: ["cron-scheduled-job-alerts", finding.kind, finding.job],
          extra: { runId: finding.runId, error: finding.error },
        });
      }
      return {
        status: stats.deadlineHit ? "partial" : "success",
        stats: { findings: stats.findings.length, deadlineHit: stats.deadlineHit },
      };
    },
  },
} satisfies Record<string, ScheduledJob>;
export type ScheduledJobName = keyof typeof scheduledJobs;

/** Own-property lookup, so names like `constructor` don't resolve to prototype members. */
export function getScheduledJob(name: string): ScheduledJob | undefined {
  return Object.hasOwn(scheduledJobs, name) ? scheduledJobs[name as ScheduledJobName] : undefined;
}
