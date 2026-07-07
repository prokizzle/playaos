import "server-only";

import { dbAdmin, emailLogs, webhookLogs } from "@playa-os/db";
import { and, desc, eq, lt, or } from "drizzle-orm";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const MIN_LIMIT = 1;

export interface AuditTimelineFilters {
  emailType?: string;
  provider?: string;
}

/**
 * Composite keyset cursor: per-source `(timestamp, id)` boundary. Two sources
 * (email + webhook) have disjoint id spaces, so a single shared cursor can't be
 * one tuple — each source carries its own boundary. Encoded as base64 JSON so it
 * can travel through a URL/search param unchanged.
 */
interface SourceCursor {
  ts: string;
  id: string;
}
interface AuditCursor {
  email?: SourceCursor;
  webhook?: SourceCursor;
}

export interface OrgAuditTimeline {
  emailLogs: Array<{
    id: string;
    email_type: string;
    subject: string;
    sent_at: string | null;
    opened_at: string | null;
    clicked_at: string | null;
    user: { name: string } | null;
  }>;
  webhookLogs: Array<{
    id: string;
    provider: string;
    event_type: string;
    processing_status: string | null;
    error_message: string | null;
    created_at: string | null;
  }>;
  nextCursor: string | null;
}

function encodeCursor(cursor: AuditCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64");
}

function decodeCursor(raw: string | undefined): AuditCursor {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as unknown;
    if (parsed && typeof parsed === "object") return parsed as AuditCursor;
  } catch {
    // Malformed cursor → treat as a fresh first page rather than throwing.
  }
  return {};
}

/**
 * Read-only org-security audit timeline for the *target* org. Returns the two
 * sources AuditTimeline accepts (emailLogs + webhookLogs), org-scoped to `orgId`,
 * newest-first, keyset-paginated. Authz is enforced by the caller (the page)
 * via requireOrgAccess before this runs. No tRPC, no mutations.
 */
export async function getOrgAuditTimeline(
  orgId: string,
  opts: { filters?: AuditTimelineFilters; cursor?: string; limit?: number } = {},
): Promise<OrgAuditTimeline> {
  const limit = Math.max(MIN_LIMIT, Math.min(opts.limit ?? DEFAULT_LIMIT, MAX_LIMIT));
  const cursor = decodeCursor(opts.cursor);

  const emailWhere = [eq(emailLogs.orgId, orgId)];
  if (opts.filters?.emailType) emailWhere.push(eq(emailLogs.emailType, opts.filters.emailType));
  if (cursor.email) {
    // Keyset: rows strictly older than the boundary, or equal-timestamp with a
    // smaller id — so rows sharing the boundary timestamp stay reachable.
    const keyset = or(
      lt(emailLogs.sentAt, cursor.email.ts),
      and(eq(emailLogs.sentAt, cursor.email.ts), lt(emailLogs.id, cursor.email.id)),
    );
    if (keyset) emailWhere.push(keyset);
  }

  const emailRows = await dbAdmin.query.emailLogs.findMany({
    where: and(...emailWhere),
    orderBy: [desc(emailLogs.sentAt), desc(emailLogs.id)],
    limit,
    with: { profile: { columns: { name: true } } },
  });

  const webhookWhere = [eq(webhookLogs.orgId, orgId)];
  if (opts.filters?.provider) webhookWhere.push(eq(webhookLogs.provider, opts.filters.provider));
  if (cursor.webhook) {
    const keyset = or(
      lt(webhookLogs.createdAt, cursor.webhook.ts),
      and(eq(webhookLogs.createdAt, cursor.webhook.ts), lt(webhookLogs.id, cursor.webhook.id)),
    );
    if (keyset) webhookWhere.push(keyset);
  }

  const webhookRows = await dbAdmin
    .select({
      id: webhookLogs.id,
      provider: webhookLogs.provider,
      eventType: webhookLogs.eventType,
      processingStatus: webhookLogs.processingStatus,
      errorMessage: webhookLogs.errorMessage,
      createdAt: webhookLogs.createdAt,
    })
    .from(webhookLogs)
    .where(and(...webhookWhere))
    .orderBy(desc(webhookLogs.createdAt), desc(webhookLogs.id))
    .limit(limit);

  const mappedEmailLogs = emailRows.map((e) => ({
    id: e.id,
    email_type: e.emailType,
    subject: e.subject,
    sent_at: e.sentAt,
    opened_at: e.openedAt,
    clicked_at: e.clickedAt,
    user: (e.profile as { name: string } | null) ?? null,
  }));

  const mappedWebhookLogs = webhookRows.map((w) => ({
    id: w.id,
    provider: w.provider,
    event_type: w.eventType,
    processing_status: w.processingStatus,
    error_message: w.errorMessage,
    created_at: w.createdAt,
  }));

  // Per-source composite boundary: only a source that filled a full page can have
  // more rows, so only it contributes a boundary. Each boundary is the page-bottom
  // `(timestamp, id)`. A source whose timestamp is null can't be a keyset boundary
  // (null sorts last and breaks `lt`), so it contributes nothing.
  const next: AuditCursor = {};
  if (emailRows.length === limit) {
    const last = emailRows[emailRows.length - 1];
    if (last?.sentAt) next.email = { ts: last.sentAt, id: last.id };
  }
  if (webhookRows.length === limit) {
    const last = webhookRows[webhookRows.length - 1];
    if (last?.createdAt) next.webhook = { ts: last.createdAt, id: last.id };
  }
  const nextCursor = next.email || next.webhook ? encodeCursor(next) : null;

  return { emailLogs: mappedEmailLogs, webhookLogs: mappedWebhookLogs, nextCursor };
}
