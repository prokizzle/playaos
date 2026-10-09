import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles, webhookLogs } from "@playa-os/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";

import { isReplayablePayload } from "./webhook-activities";

export class WebhookAdminError extends Error {
  constructor(
    message: string,
    public readonly code: "not_found" | "conflict" | "validation",
  ) {
    super(message);
  }
}
export type MatchSelection = { kind: "candidate"; profileId: string } | { kind: "email"; email: string };
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Only payer presentation leaves the server; arbitrary provider fields may contain secrets. */
export function presentWebhookPayload(payload: unknown) {
  if (!isRecord(payload) || !isRecord(payload.data)) return null;
  const data: Record<string, string | number | null> = {};
  for (const key of [
    "id",
    "email",
    "first_name",
    "last_name",
    "phone",
    "amount",
    "title",
    "transaction_id",
    "status",
  ]) {
    const value = payload.data[key];
    if (typeof value === "string" || typeof value === "number" || value === null) data[key] = value;
  }
  return { data };
}

export async function getAdminWebhooks(orgId: string) {
  const logs = await dbAdmin
    .select()
    .from(webhookLogs)
    .where(eq(webhookLogs.orgId, orgId))
    .orderBy(desc(webhookLogs.createdAt))
    .limit(200);
  // PGMQ metrics are global. Count only messages belonging to this org instead.
  const queueStatus = [];
  for (const [queueName, physical] of [
    ["givebutter_replay", "playaos_givebutter_replay_queue"],
    ["givebutter_refund", "playaos_givebutter_refund_queue"],
    ["givebutter_orphan_cleanup", "playaos_givebutter_orphan_cleanup_queue"],
  ] as const) {
    const live = await dbAdmin.execute<{ depth: number; max_reads: number; oldest: string | null }>(sql`
      select count(*)::int as depth, coalesce(max(read_ct), 0)::int as max_reads, min(enqueued_at)::text as oldest
      from ${sql.identifier("pgmq")}.${sql.identifier(`q_${physical}`)} where message->>'orgId' = ${orgId}`);
    const archived = await dbAdmin.execute<{ count: number; latest: string | null }>(sql`
      select count(*)::int as count, max(archived_at)::text as latest
      from ${sql.identifier("pgmq")}.${sql.identifier(`a_${physical}`)} where message->>'orgId' = ${orgId}`);
    queueStatus.push({
      queueName,
      queueDepth: live[0]?.depth ?? 0,
      maxReadCount: live[0]?.max_reads ?? 0,
      oldestEnqueuedAt: live[0]?.oldest ?? null,
      archivedCount: archived[0]?.count ?? 0,
      latestArchivedAt: archived[0]?.latest ?? null,
    });
  }
  return {
    logs: logs.map((row) => ({
      id: row.id,
      provider: row.provider,
      eventType: row.eventType,
      processingStatus: row.processingStatus,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt,
      processedAt: row.processedAt,
      payload: presentWebhookPayload(row.payload),
    })),
    queueStatus,
  };
}

export interface WebhookCandidate {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  signals: { name: "exact" | "partial" | "none"; phone: "exact" | "none" };
  score: number;
}
const phoneTail = (phone: string | null) => {
  const digits = phone?.replace(/\D/g, "") ?? "";
  return digits.length >= 10 ? digits.slice(-10) : null;
};
export async function rankWebhookCandidates(
  orgId: string,
  payer: { firstName: string | null; lastName: string | null; phone: string | null },
): Promise<WebhookCandidate[]> {
  const first = payer.firstName?.trim().toLowerCase() ?? "";
  const last = payer.lastName?.trim().toLowerCase() ?? "";
  const phone = phoneTail(payer.phone);
  if (!first && !last && !phone) return [];
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      phone: profiles.phone,
      status: profiles.status,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`(
    (${first} <> '' and lower(trim(${profiles.firstName})) = ${first}) or
    (${last} <> '' and lower(trim(${profiles.lastName})) = ${last}) or
    (${phone}::text is not null and right(regexp_replace(coalesce(${profiles.phone}, ''), '[^0-9]', '', 'g'), 10) = ${phone})
  )`,
      ),
    );
  return rows
    .map((row): WebhookCandidate => {
      const firstMatches = Boolean(first && row.firstName.trim().toLowerCase() === first);
      const lastMatches = Boolean(last && row.lastName.trim().toLowerCase() === last);
      const name = firstMatches && lastMatches ? "exact" : firstMatches || lastMatches ? "partial" : "none";
      const phoneMatch = phone && phoneTail(row.phone) === phone ? "exact" : "none";
      return {
        id: row.id,
        name: row.name ?? `${row.firstName} ${row.lastName}`.trim(),
        email: row.email ?? "",
        phone: row.phone,
        status: row.status ?? "",
        signals: { name, phone: phoneMatch },
        score: (name === "exact" ? 10 : name === "partial" ? 3 : 0) + (phoneMatch === "exact" ? 5 : 0),
      };
    })
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || Number(b.status === "active") - Number(a.status === "active") || a.id.localeCompare(b.id),
    )
    .slice(0, 5);
}

async function lockFailedLog(tx: Tx, orgId: string, id: string) {
  const [log] = await tx
    .select()
    .from(webhookLogs)
    .where(and(eq(webhookLogs.orgId, orgId), eq(webhookLogs.id, id)))
    .for("update");
  if (!log) throw new WebhookAdminError("Webhook log not found", "not_found");
  if (isRecord(log.payload) && log.payload.playaos_replay_state === "queued")
    throw new WebhookAdminError("Webhook replay is already queued", "conflict");
  if (log.processingStatus !== "failed") throw new WebhookAdminError("Only failed webhooks can be retried", "conflict");
  if (
    log.provider !== "givebutter" ||
    !isRecord(log.payload) ||
    log.payload.event !== log.eventType ||
    !isReplayablePayload(log.eventType, log.payload)
  )
    throw new WebhookAdminError("Unsupported webhook event or payload", "validation");
  return log;
}
async function queueReplay(tx: Tx, orgId: string, id: string, replayVersion: number) {
  const payload = JSON.stringify({ type: "givebutter_replay", orgId, webhookLogId: id, retryCount: 0, replayVersion });
  await tx.execute(sql`select pgmq.send('playaos_givebutter_replay_queue', ${payload}::jsonb)`);
}
function withAudit(payload: unknown, actorId: string, details: Record<string, unknown>) {
  if (!isRecord(payload)) throw new WebhookAdminError("Invalid webhook payload", "validation");
  const prior = Array.isArray(payload.playaos_admin_audit) ? payload.playaos_admin_audit : [];
  return {
    ...payload,
    playaos_replay_version:
      typeof payload.playaos_replay_version === "number" &&
      Number.isSafeInteger(payload.playaos_replay_version) &&
      payload.playaos_replay_version >= 0
        ? payload.playaos_replay_version + 1
        : 1,
    playaos_replay_state: "queued",
    playaos_replay_claim_id: null,
    playaos_admin_audit: [...prior, { actorProfileId: actorId, at: new Date().toISOString(), ...details }],
  };
}
export async function retryWebhook(orgId: string, id: string, actorId: string) {
  await dbAdmin.transaction(async (tx) => {
    const log = await lockFailedLog(tx, orgId, id);
    const payload = withAudit(log.payload, actorId, { action: "retry" });
    await tx
      .update(webhookLogs)
      .set({ payload, processingStatus: "pending" })
      .where(and(eq(webhookLogs.orgId, orgId), eq(webhookLogs.id, id)));
    await queueReplay(tx, orgId, id, payload.playaos_replay_version);
  });
  return { queued: true as const };
}
export async function matchFailedWebhook(orgId: string, id: string, actorId: string, selection: MatchSelection) {
  await dbAdmin.transaction(async (tx) => {
    const log = await lockFailedLog(tx, orgId, id);
    if (log.eventType === "refund.created")
      throw new WebhookAdminError("Refunds match their transaction, not a payer email", "validation");
    const matchedProfiles = await tx
      .select({ id: profiles.id, email: profiles.email, status: profiles.status })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          selection.kind === "candidate"
            ? eq(profiles.id, selection.profileId)
            : sql`lower(${profiles.email}) = ${selection.email.trim().toLowerCase()}`,
        ),
      )
      .limit(2);
    if (matchedProfiles.length > 1) throw new WebhookAdminError("Multiple profiles match this email", "conflict");
    const profile = matchedProfiles[0];
    if (!profile?.email) throw new WebhookAdminError("Profile not found", "not_found");
    if (profile.status !== "active") throw new WebhookAdminError("Selected profile is not active", "validation");
    if (!isRecord(log.payload) || !isRecord(log.payload.data))
      throw new WebhookAdminError("Invalid payload", "validation");
    const payload = withAudit({ ...log.payload, data: { ...log.payload.data, email: profile.email } }, actorId, {
      action: "match",
      matchedToProfileId: profile.id,
      originalEmail: log.payload.data.email,
      newEmail: profile.email,
    });
    await tx
      .update(webhookLogs)
      .set({ payload, processingStatus: "pending" })
      .where(and(eq(webhookLogs.orgId, orgId), eq(webhookLogs.id, id)));
    await queueReplay(tx, orgId, id, payload.playaos_replay_version);
  });
  return { queued: true as const };
}
export async function retryFailedWebhooks(orgId: string, actorId: string) {
  const rows = await dbAdmin
    .select({ id: webhookLogs.id })
    .from(webhookLogs)
    .where(
      and(
        eq(webhookLogs.orgId, orgId),
        eq(webhookLogs.provider, "givebutter"),
        eq(webhookLogs.processingStatus, "failed"),
      ),
    );
  let queued = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await retryWebhook(orgId, row.id, actorId);
      queued++;
    } catch {
      failed++;
    }
  }
  return { queued, failed };
}
