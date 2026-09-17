/**
 * PLA-1218 — route cron findings to watched channels.
 *
 * SQL cron functions still RAISE WARNING into the Postgres log. When Vault is
 * armed they also soft-dispatch these Node jobs, which:
 * - email camp admins an application-audit digest (Waffles parity)
 * - return webhook / scheduled-job findings for Sentry capture in services/api
 */

import { dbAdmin } from "@playa-os/db/client";
import { applications, organizations, profiles, scheduledJobRuns, webhookLogs } from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, desc, eq, gte, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { BroadcastEmail } from "../email/templates/broadcast";

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

export interface CronAlertsRunOptions {
  deadlineAt?: number;
  now?: Date;
}

async function listAdminEmails(orgId: string): Promise<Array<{ email: string; firstName: string | null }>> {
  const rows = await dbAdmin
    .select({ email: profiles.email, firstName: profiles.firstName })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        inArray(profiles.role, ["admin", "super_admin"]),
        inArray(profiles.status, ["active", "approved"]),
        isNotNull(profiles.email),
      ),
    );
  return rows
    .map((r) => ({ email: String(r.email), firstName: r.firstName?.trim() ? r.firstName : null }))
    .filter((r) => r.email.includes("@"));
}

export interface ApplicationAuditCamp {
  orgId: string;
  slug: string;
  stuck: number;
}

export interface ApplicationAuditStats {
  camps: number;
  stuckTotal: number;
  emailsAttempted: number;
  emailErrors: number;
  deadlineHit: boolean;
}

/** Camps with applications stuck in interview_scheduled without a future booking. */
export async function listStuckApplicationCamps(): Promise<ApplicationAuditCamp[]> {
  const rows = await dbAdmin
    .select({
      orgId: applications.orgId,
      slug: organizations.slug,
      stuck: sql<number>`count(*)::int`,
    })
    .from(applications)
    .innerJoin(organizations, eq(organizations.id, applications.orgId))
    .where(
      and(
        eq(applications.status, "interview_scheduled"),
        sql`NOT EXISTS (
          SELECT 1 FROM interview_bookings ib
          WHERE ib.application_id = ${applications.id}
            AND ib.org_id = ${applications.orgId}
            AND ib.status = 'confirmed'
            AND ib.ends_at > now()
        )`,
      ),
    )
    .groupBy(applications.orgId, organizations.slug)
    .orderBy(organizations.slug);

  return rows.map((r) => ({ orgId: r.orgId, slug: r.slug, stuck: Number(r.stuck) }));
}

export async function runApplicationAuditAlerts(opts: CronAlertsRunOptions = {}): Promise<ApplicationAuditStats> {
  const stats: ApplicationAuditStats = {
    camps: 0,
    stuckTotal: 0,
    emailsAttempted: 0,
    emailErrors: 0,
    deadlineHit: false,
  };

  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    return stats;
  }

  const camps = await listStuckApplicationCamps();
  stats.camps = camps.length;
  stats.stuckTotal = camps.reduce((n, c) => n + c.stuck, 0);

  for (const camp of camps) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      break;
    }

    const admins = await listAdminEmails(camp.orgId);
    if (admins.length === 0) {
      logWarning("application-audit: no admin emails for camp", {
        action: "runApplicationAuditAlerts",
        extra: { orgId: camp.orgId, slug: camp.slug, stuck: camp.stuck },
      });
      continue;
    }

    const appsUrl = `${orgOrigin(camp.slug)}/admin/applications`;
    const subject = `[Audit] ${camp.stuck} interview_scheduled application${camp.stuck === 1 ? "" : "s"} without a future booking`;
    const body = [
      `${camp.stuck} application${camp.stuck === 1 ? "" : "s"} for ${camp.slug} are marked interview_scheduled but have no confirmed future booking.`,
      "",
      "Review them here:",
      appsUrl,
    ].join("\n");

    for (const admin of admins) {
      if (pastDeadline(opts.deadlineAt)) {
        stats.deadlineHit = true;
        break;
      }
      stats.emailsAttempted++;
      try {
        const firstName = admin.firstName ?? "Admin";
        const result = await sendEmail({
          to: admin.email,
          subject,
          react: BroadcastEmail({
            firstName,
            subject,
            body,
          }),
          emailType: "broadcast",
          orgId: camp.orgId,
        });
        // sendEmail reports provider/queue failures as { success: false } rather
        // than throwing — count those as errors so the digest doesn't silently pass.
        if (!result.success) {
          stats.emailErrors++;
          logError(new Error(result.error ?? "sendEmail failed"), {
            action: "runApplicationAuditAlerts.send",
            extra: { orgId: camp.orgId, email: admin.email },
          });
        }
      } catch (err) {
        stats.emailErrors++;
        logError(err, {
          action: "runApplicationAuditAlerts.send",
          extra: { orgId: camp.orgId, email: admin.email },
        });
      }
    }
  }

  return stats;
}

export interface WebhookAlertBucket {
  orgId: string;
  slug: string;
  provider: string;
  failures: number;
  message: string;
}

export interface WebhookAlertStats {
  buckets: WebhookAlertBucket[];
  failureTotal: number;
  deadlineHit: boolean;
}

/** Failed webhook_logs in the last 6h, grouped per camp + provider. */
export async function runWebhookAlerts(opts: CronAlertsRunOptions = {}): Promise<WebhookAlertStats> {
  const stats: WebhookAlertStats = { buckets: [], failureTotal: 0, deadlineHit: false };
  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    return stats;
  }

  const since = new Date((opts.now ?? new Date()).getTime() - 6 * 60 * 60 * 1000).toISOString();
  const rows = await dbAdmin
    .select({
      orgId: webhookLogs.orgId,
      slug: organizations.slug,
      provider: webhookLogs.provider,
      failures: sql<number>`count(*)::int`,
    })
    .from(webhookLogs)
    .innerJoin(organizations, eq(organizations.id, webhookLogs.orgId))
    .where(and(eq(webhookLogs.processingStatus, "failed"), gte(webhookLogs.createdAt, since)))
    .groupBy(webhookLogs.orgId, organizations.slug, webhookLogs.provider)
    .orderBy(organizations.slug, webhookLogs.provider);

  stats.buckets = rows.map((r) => {
    const failures = Number(r.failures);
    return {
      orgId: r.orgId,
      slug: r.slug,
      provider: r.provider,
      failures,
      message: `cron:webhook-alerts: camp ${r.slug} (org ${r.orgId}): ${failures} ${r.provider} webhook failures in last 6h`,
    };
  });
  stats.failureTotal = stats.buckets.reduce((n, b) => n + b.failures, 0);
  return stats;
}

export interface ScheduledJobAlertFinding {
  kind: "run_failed" | "run_orphaned";
  job: string;
  message: string;
  runId?: string;
  error?: string | null;
}

export interface ScheduledJobAlertStats {
  findings: ScheduledJobAlertFinding[];
  deadlineHit: boolean;
}

/**
 * Ledger findings the SQL watchdog already WARNINGs on — surfaced for Sentry.
 * Email-retry backlog bands stay SQL-only until that job is armed (PLA-1211).
 */
export async function runScheduledJobRunAlerts(opts: CronAlertsRunOptions = {}): Promise<ScheduledJobAlertStats> {
  const stats: ScheduledJobAlertStats = { findings: [], deadlineHit: false };
  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    return stats;
  }

  const now = opts.now ?? new Date();
  const failedSinceMs = now.getTime() - 2 * 60 * 60 * 1000;

  const failedRows = await dbAdmin
    .selectDistinctOn([scheduledJobRuns.job], {
      job: scheduledJobRuns.job,
      status: scheduledJobRuns.status,
      error: scheduledJobRuns.error,
      finishedAt: scheduledJobRuns.finishedAt,
    })
    .from(scheduledJobRuns)
    .where(ne(scheduledJobRuns.status, "running"))
    .orderBy(scheduledJobRuns.job, desc(scheduledJobRuns.startedAt));

  for (const run of failedRows) {
    // scheduledJobRuns.finishedAt is a Drizzle timestamp(mode: "string") — Postgres
    // format ("2026-09-17 11:30:00+00"). Comparing that raw string against an ISO
    // string is always false (' ' vs 'T' separator), so normalize to ISO and compare
    // parsed epochs. The offset pad keeps "+00" (Drizzle's form) parseable everywhere.
    const finishedMs = run.finishedAt
      ? Date.parse(run.finishedAt.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"))
      : NaN;
    if (run.status === "failed" && !Number.isNaN(finishedMs) && finishedMs >= failedSinceMs) {
      stats.findings.push({
        kind: "run_failed",
        job: run.job,
        error: run.error,
        message: `cron:scheduled-job-alerts: ${run.job} run_failed (finished ${run.finishedAt}: ${run.error ?? "unknown"})`,
      });
    }
  }

  const orphaned = await dbAdmin
    .select({
      id: scheduledJobRuns.id,
      job: scheduledJobRuns.job,
      startedAt: scheduledJobRuns.startedAt,
      leaseExpiresAt: scheduledJobRuns.leaseExpiresAt,
    })
    .from(scheduledJobRuns)
    .where(and(eq(scheduledJobRuns.status, "running"), lt(scheduledJobRuns.leaseExpiresAt, now.toISOString())));

  for (const run of orphaned) {
    stats.findings.push({
      kind: "run_orphaned",
      job: run.job,
      runId: run.id,
      message: `cron:scheduled-job-alerts: ${run.job} run_orphaned (run ${run.id}, started ${run.startedAt}, lease expired ${run.leaseExpiresAt})`,
    });
  }

  return stats;
}
