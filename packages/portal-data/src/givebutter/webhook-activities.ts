/**
 * Givebutter failed webhook-activity import (PLA-1213).
 *
 * Per active integration with a webhook_id, page through Givebutter's failed
 * deliveries from a stored cursor (never restart mid-backlog at page 1), write
 * each new activity into webhook_logs, claim it in givebutter_webhook_activities
 * for de-dupe, and enqueue givebutter_replay so the Edge consumer re-posts to
 * the camp subdomain.
 */

import { dbAdmin } from "@playa-os/db/client";
import {
  givebutterIntegrations,
  givebutterWebhookActivities,
  givebutterWebhookActivityCursors,
  webhookLogs,
} from "@playa-os/db/schema";
import { shouldAbortJobOnTransientDbError } from "@playa-os/portal-auth/transient-db-retry";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { resolveGivebutterSecrets } from "@playa-os/portal-data/givebutter/credentials";
import type { GivebutterWebhookActivity } from "@playa-os/portal-data/givebutter/response-schemas";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import type { GivebutterReplayPayload } from "@playa-os/queue";
import { enqueue } from "@playa-os/queue";
import { and, eq, sql } from "drizzle-orm";

/** Events the portal receiver can process (mirrors route.ts). */
const REPLAYABLE_EVENTS = new Set(["ticket.created", "transaction.succeeded", "refund.created"]);

/** Cap pages per org per run so a deep backlog yields to the route deadline. */
const MAX_PAGES_PER_ORG = 10;

const RESPONSE_SNIPPET_LENGTH = 500;

export interface OrgWebhookActivitiesStats {
  orgId: string;
  scanned: number;
  inserted: number;
  enqueued: number;
  skipped: number;
  pages: number;
  truncated: boolean;
  deadlineHit: boolean;
}

export interface GivebutterWebhookActivitiesStats {
  orgs: number;
  scanned: number;
  inserted: number;
  enqueued: number;
  skipped: number;
  orgErrors: number;
  truncated: boolean;
  deadlineHit: boolean;
}

export interface WebhookActivitiesRunOptions {
  deadlineAt?: number;
}

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/** Normalize space-separated Givebutter timestamps to ISO UTC before replay. */
export function normalizeReplayableActivityPayload(payload: unknown): unknown {
  if (!isRecord(payload) || !isRecord(payload.data)) return payload;

  const createdAt = payload.data.created_at;
  if (typeof createdAt !== "string") return payload;

  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(createdAt) ? `${createdAt.replace(" ", "T")}Z` : createdAt;
  const normalized = new Date(iso);
  if (Number.isNaN(normalized.getTime())) return payload;

  return {
    ...payload,
    data: {
      ...payload.data,
      created_at: normalized.toISOString(),
    },
  };
}

export function getPayloadDataId(payload: unknown): string | null {
  if (!isRecord(payload) || !isRecord(payload.data)) return null;
  const id = payload.data.id;
  if (typeof id === "string" || typeof id === "number") return String(id);
  return null;
}

/** Structural checks aligned with the portal receiver's type guards. */
export function isReplayablePayload(event: string, payload: unknown): boolean {
  if (!isRecord(payload) || !isRecord(payload.data)) return false;
  const data = payload.data;

  if (event === "transaction.succeeded") {
    return (
      typeof data.id === "string" &&
      typeof data.email === "string" &&
      typeof data.created_at === "string" &&
      !Number.isNaN(Date.parse(data.created_at)) &&
      typeof data.amount === "number" &&
      typeof data.payment_method === "string" &&
      typeof data.status === "string"
    );
  }
  if (event === "ticket.created") {
    return (
      typeof data.id === "string" &&
      typeof data.email === "string" &&
      typeof data.title === "string" &&
      typeof data.created_at === "string" &&
      typeof data.transaction_id === "string" &&
      typeof data.price === "number"
    );
  }
  if (event === "refund.created") {
    return typeof data.transaction_id === "string" || typeof data.transaction_id === "number";
  }
  return false;
}

function stringifySnippet(value: unknown): string {
  try {
    return (JSON.stringify(value) ?? String(value)).slice(0, RESPONSE_SNIPPET_LENGTH);
  } catch {
    return "[unserializable response]";
  }
}

async function loadCursorPage(orgId: string, webhookId: string): Promise<number> {
  const row = await dbAdmin.query.givebutterWebhookActivityCursors.findFirst({
    where: eq(givebutterWebhookActivityCursors.orgId, orgId),
    columns: { nextPage: true, webhookId: true },
  });
  // Reconnect / new subscription → start over; do not reuse another webhook's page offset.
  if (!row || row.webhookId !== webhookId) return 1;
  return row.nextPage >= 1 ? row.nextPage : 1;
}

async function saveCursorPage(orgId: string, webhookId: string, nextPage: number): Promise<void> {
  const now = new Date().toISOString();
  await dbAdmin
    .insert(givebutterWebhookActivityCursors)
    .values({ orgId, webhookId, nextPage, updatedAt: now })
    .onConflictDoUpdate({
      target: givebutterWebhookActivityCursors.orgId,
      set: { webhookId, nextPage, updatedAt: now },
    });
}

async function activityAlreadySeen(orgId: string, activityId: string): Promise<boolean> {
  const existing = await dbAdmin.query.givebutterWebhookActivities.findFirst({
    where: and(eq(givebutterWebhookActivities.orgId, orgId), eq(givebutterWebhookActivities.activityId, activityId)),
    columns: { id: true, status: true },
  });
  // `pending` means a prior run claimed then failed before enqueue — retry it.
  return Boolean(existing && existing.status !== "pending");
}

async function findPayloadLog(
  orgId: string,
  eventType: string,
  dataId: string,
): Promise<{ id: string; processingStatus: string | null } | null> {
  const rows = await dbAdmin
    .select({ id: webhookLogs.id, processingStatus: webhookLogs.processingStatus })
    .from(webhookLogs)
    .where(
      and(
        eq(webhookLogs.orgId, orgId),
        eq(webhookLogs.provider, "givebutter"),
        eq(webhookLogs.eventType, eventType),
        sql`${webhookLogs.payload}->'data'->>'id' = ${dataId}`,
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function claimActivityRow(
  orgId: string,
  activity: GivebutterWebhookActivity,
  status: string,
): Promise<"claimed" | "duplicate"> {
  // Upsert, not a bare insert: `pending` rows from a prior failed run already
  // exist, and UNIQUE (org_id, activity_id) would reject the retry. The
  // setWhere guard reclaims only rows still `pending` — a terminal claim
  // (enqueued/skipped/invalid) leaves RETURNING empty, which is the de-dupe.
  const rows = await dbAdmin
    .insert(givebutterWebhookActivities)
    .values({
      orgId,
      activityId: activity.id,
      eventType: activity.event,
      status,
      processedAt: status === "pending" ? null : new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [givebutterWebhookActivities.orgId, givebutterWebhookActivities.activityId],
      set: { status, processedAt: status === "pending" ? null : new Date().toISOString() },
      setWhere: eq(givebutterWebhookActivities.status, "pending"),
    })
    .returning({ id: givebutterWebhookActivities.id });
  return rows.length > 0 ? "claimed" : "duplicate";
}

async function enqueueReplay(orgId: string, webhookLogId: string): Promise<void> {
  const replayPayload: GivebutterReplayPayload = {
    type: "givebutter_replay",
    webhookLogId,
    orgId,
    retryCount: 0,
  };
  await enqueue("givebutter_replay", replayPayload);
}

async function importActivity(
  orgId: string,
  activity: GivebutterWebhookActivity,
): Promise<"inserted" | "enqueued" | "requeued" | "skipped"> {
  if (!REPLAYABLE_EVENTS.has(activity.event)) return "skipped";

  if (await activityAlreadySeen(orgId, activity.id)) return "skipped";

  const normalizedPayload = normalizeReplayableActivityPayload(activity.payload);
  if (!isReplayablePayload(activity.event, normalizedPayload)) {
    logWarning("Givebutter activity payload failed replay schema validation", {
      action: "givebutterWebhookActivities.invalidPayload",
      extra: { orgId, activityId: activity.id, event: activity.event, tag: "gb.activity.invalid_payload" },
    });
    await claimActivityRow(orgId, activity, "invalid");
    return "skipped";
  }

  const dataId = getPayloadDataId(activity.payload);
  if (dataId) {
    const existing = await findPayloadLog(orgId, activity.event, dataId);
    if (existing?.processingStatus === "processed") {
      // Live delivery already succeeded — claim the activity id so we never re-check it.
      await claimActivityRow(orgId, activity, "skipped");
      return "skipped";
    }
    if (existing) {
      // Pending/failed live row: re-queue replay against that log rather than inserting another.
      if ((await claimActivityRow(orgId, activity, "pending")) === "duplicate") return "skipped";
      await enqueueReplay(orgId, existing.id);
      await dbAdmin
        .update(givebutterWebhookActivities)
        .set({ status: "enqueued", processedAt: new Date().toISOString() })
        .where(
          and(eq(givebutterWebhookActivities.orgId, orgId), eq(givebutterWebhookActivities.activityId, activity.id)),
        );
      return "requeued";
    }
  } else {
    logWarning("Givebutter activity payload missing data.id", {
      action: "givebutterWebhookActivities.unknownShape",
      extra: { orgId, activityId: activity.id, tag: "gb.activity.unknown_event_shape" },
    });
  }

  // Claim activity id first — unique (org_id, activity_id) is the de-dupe gate.
  if ((await claimActivityRow(orgId, activity, "pending")) === "duplicate") return "skipped";

  let logId: string;
  try {
    const [row] = await dbAdmin
      .insert(webhookLogs)
      .values({
        provider: "givebutter",
        eventType: activity.event,
        payload: normalizedPayload as Record<string, unknown>,
        orgId,
        providerEventId: `activity:${activity.id}`,
        processingStatus: "failed",
        errorMessage: `Pulled from Givebutter activity ${activity.id}. Response: ${stringifySnippet(activity.response)}`,
        createdAt: activity.created_at,
      })
      .returning({ id: webhookLogs.id });
    if (!row) throw new Error("webhook_logs insert returned no row");
    logId = row.id;
  } catch (err) {
    if (isUniqueViolation(err)) {
      await dbAdmin
        .update(givebutterWebhookActivities)
        .set({ status: "skipped", processedAt: new Date().toISOString() })
        .where(
          and(eq(givebutterWebhookActivities.orgId, orgId), eq(givebutterWebhookActivities.activityId, activity.id)),
        );
      return "skipped";
    }
    throw err;
  }

  await enqueueReplay(orgId, logId);

  await dbAdmin
    .update(givebutterWebhookActivities)
    .set({ status: "enqueued", processedAt: new Date().toISOString() })
    .where(and(eq(givebutterWebhookActivities.orgId, orgId), eq(givebutterWebhookActivities.activityId, activity.id)));

  return "enqueued";
}

export async function syncOrgFailedWebhookActivities(
  orgId: string,
  apiKey: string,
  webhookId: string,
  opts: WebhookActivitiesRunOptions = {},
): Promise<OrgWebhookActivitiesStats> {
  const stats: OrgWebhookActivitiesStats = {
    orgId,
    scanned: 0,
    inserted: 0,
    enqueued: 0,
    skipped: 0,
    pages: 0,
    truncated: false,
    deadlineHit: false,
  };

  const client = new GivebutterClient(apiKey);
  let page = await loadCursorPage(orgId, webhookId);

  for (let i = 0; i < MAX_PAGES_PER_ORG; i++) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      break;
    }

    const { data, meta } = await client.listWebhookActivities(webhookId, { status: "failed", page });
    stats.pages++;
    stats.scanned += data.length;

    for (const activity of data) {
      if (pastDeadline(opts.deadlineAt)) {
        stats.deadlineHit = true;
        break;
      }
      try {
        const result = await importActivity(orgId, activity);
        if (result === "enqueued") {
          stats.inserted++;
          stats.enqueued++;
        } else if (result === "requeued") {
          stats.enqueued++;
        } else {
          stats.skipped++;
        }
      } catch (err) {
        // PLA-1234 / waffles #607: abort the run on DB outages so logError does not
        // fire once per activity (and Sentry floods). The job route logs once.
        if (shouldAbortJobOnTransientDbError(err)) throw err;
        stats.skipped++;
        logError(err, {
          action: "givebutterWebhookActivities.importFailed",
          extra: { orgId, activityId: activity.id },
        });
      }
    }

    const lastPage = meta?.last_page ?? page;
    const currentPage = meta?.current_page ?? page;

    if (stats.deadlineHit) {
      // Resume this page next run — work may be incomplete.
      await saveCursorPage(orgId, webhookId, page);
      break;
    }

    if (currentPage >= lastPage || lastPage < 1) {
      await saveCursorPage(orgId, webhookId, 1);
      break;
    }

    page = currentPage + 1;
    if (i === MAX_PAGES_PER_ORG - 1) {
      stats.truncated = true;
      await saveCursorPage(orgId, webhookId, page);
    } else {
      await saveCursorPage(orgId, webhookId, page);
    }
  }

  return stats;
}

/** Multi-camp runner for the ADR-089 `givebutter-webhook-activities` job. */
export async function runGivebutterWebhookActivities(
  opts: WebhookActivitiesRunOptions = {},
): Promise<GivebutterWebhookActivitiesStats> {
  const totals: GivebutterWebhookActivitiesStats = {
    orgs: 0,
    scanned: 0,
    inserted: 0,
    enqueued: 0,
    skipped: 0,
    orgErrors: 0,
    truncated: false,
    deadlineHit: false,
  };

  const rows = await dbAdmin.query.givebutterIntegrations.findMany({
    where: eq(givebutterIntegrations.isActive, true),
    columns: {
      orgId: true,
      apiKey: true,
      webhookSecret: true,
      webhookId: true,
      credentialsVaultId: true,
    },
    orderBy: (t, { asc }) => [asc(t.orgId)],
  });

  for (const row of rows) {
    if (pastDeadline(opts.deadlineAt)) {
      totals.deadlineHit = true;
      break;
    }
    if (!row.webhookId) {
      logWarning("Active Givebutter integration has no webhook_id; skipping activity import", {
        action: "givebutterWebhookActivities.skipNoWebhookId",
        extra: { orgId: row.orgId },
      });
      continue;
    }

    totals.orgs++;
    try {
      const secrets = await resolveGivebutterSecrets(row);
      if (!secrets.apiKey) {
        totals.orgErrors++;
        logWarning("Active Givebutter integration has empty API key; skipping", {
          action: "givebutterWebhookActivities.skipEmptyKey",
          extra: { orgId: row.orgId },
        });
        continue;
      }
      const orgStats = await syncOrgFailedWebhookActivities(row.orgId, secrets.apiKey, row.webhookId, opts);
      totals.scanned += orgStats.scanned;
      totals.inserted += orgStats.inserted;
      totals.enqueued += orgStats.enqueued;
      totals.skipped += orgStats.skipped;
      totals.truncated = totals.truncated || orgStats.truncated;
      totals.deadlineHit = totals.deadlineHit || orgStats.deadlineHit;
    } catch (err) {
      // Shared outage across camps — stop the multi-org loop; one Sentry event is enough.
      if (shouldAbortJobOnTransientDbError(err)) throw err;
      totals.orgErrors++;
      logError(err, {
        action: "givebutterWebhookActivities.orgFailed",
        extra: { orgId: row.orgId },
      });
    }
  }

  return totals;
}
