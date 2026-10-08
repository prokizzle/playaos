import { dbAdmin } from "@playa-os/db/client";
import { emailLogs, emailRetries } from "@playa-os/db/schema";
import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";

import { MAX_RETRIES } from "./retry-config";
import { processDueRetries } from "./retry-executor";

/**
 * Admin delivery tab over `email_retries` — the single retry system (PLA-801, decision D3).
 * Every non-immediate `sendEmail` failure records a row there and the retry executor is the only
 * thing that re-sends one; these helpers only list rows, make one due again, or run the camp's due
 * rows through that executor. `email_logs` is read for the 7-day successful-send count only.
 */
export const DELIVERY_TABS = {
  failed: ["dead", "soft_bounced", "hard_bounced", "complained", "suppressed"],
  queued: ["pending", "in_progress"],
  succeeded: ["delivered"],
  /** Rows the executor has re-attempted at least once, whatever their state now. */
  retried: [],
} as const satisfies Record<string, readonly (typeof emailRetries.status.enumValues)[number][]>;

/** Failure states an admin may push back into the queue. Bounces/complaints/suppressions are final. */
const REQUEUEABLE = ["pending", "dead", "soft_bounced"] as const;
const PAGE_SIZE = 25;
/** A manual "retry due rows" run stops starting new sends after this, well inside the route budget. */
const MANUAL_RUN_BUDGET_MS = 30_000;

export class EmailAdminError extends Error {
  constructor(
    public code: "not_found" | "validation" | "conflict",
    message: string,
  ) {
    super(message);
  }
}

function tabFilter(tab: keyof typeof DELIVERY_TABS) {
  return tab === "retried"
    ? sql`${emailRetries.retryCount} > 0`
    : inArray(emailRetries.status, [...DELIVERY_TABS[tab]]);
}

export async function emailDeliveryPage(orgId: string, input: { tab?: keyof typeof DELIVERY_TABS; page?: number }) {
  const tab = input.tab ?? "failed";
  const cutoff = new Date(Date.now() - 7 * 86400000).toISOString();
  const [[counts], [sent]] = await Promise.all([
    dbAdmin
      .select({
        failedRecent: sql<number>`count(*) filter(where ${emailRetries.createdAt} >= ${cutoff} and ${tabFilter("failed")})::int`,
        failed: sql<number>`count(*) filter(where ${tabFilter("failed")})::int`,
        queued: sql<number>`count(*) filter(where ${tabFilter("queued")})::int`,
        succeeded: sql<number>`count(*) filter(where ${emailRetries.status} = 'delivered')::int`,
        retried: sql<number>`count(*) filter(where ${emailRetries.retryCount} > 0)::int`,
        retryable: sql<number>`count(*) filter(where ${emailRetries.status} = 'pending')::int`,
      })
      .from(emailRetries)
      .where(eq(emailRetries.orgId, orgId)),
    dbAdmin
      .select({ total: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.orgId, orgId),
          gte(emailLogs.sentAt, cutoff),
          inArray(emailLogs.status, ["sent", "delivered"]),
        ),
      ),
  ]);
  const tabCounts = {
    failed: counts?.failed ?? 0,
    queued: counts?.queued ?? 0,
    succeeded: counts?.succeeded ?? 0,
    retried: counts?.retried ?? 0,
  };
  const tabTotal = tabCounts[tab];
  const safePage = Math.min(Math.max(1, input.page ?? 1), Math.max(1, Math.ceil(tabTotal / PAGE_SIZE)));
  const rows = await dbAdmin
    .select({
      id: emailRetries.id,
      recipientAddress: emailRetries.recipientAddress,
      subject: emailRetries.subject,
      emailType: emailRetries.emailType,
      status: emailRetries.status,
      lastSmtpMessage: emailRetries.lastSmtpMessage,
      failureClass: emailRetries.failureClass,
      retryCount: emailRetries.retryCount,
      nextRetryAt: emailRetries.nextRetryAt,
      createdAt: emailRetries.createdAt,
      updatedAt: emailRetries.updatedAt,
    })
    .from(emailRetries)
    .where(and(eq(emailRetries.orgId, orgId), tabFilter(tab)))
    .orderBy(tab === "queued" ? asc(emailRetries.createdAt) : desc(emailRetries.updatedAt))
    .limit(PAGE_SIZE)
    .offset((safePage - 1) * PAGE_SIZE);
  const succeededSent = Number(sent?.total ?? 0);
  const failedRecent = counts?.failedRecent ?? 0;
  const totalSent = succeededSent + failedRecent;
  return {
    logs: rows.map((row) => ({
      id: row.id,
      recipientEmail: row.recipientAddress,
      subject: row.subject ?? "",
      emailType: row.emailType ?? "unknown",
      templateId: null,
      status: row.status,
      error: row.lastSmtpMessage,
      failureClass: row.failureClass,
      retryCount: row.retryCount,
      nextRetryAt: row.nextRetryAt,
      sentAt: row.status === "delivered" ? row.updatedAt : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    totalSent,
    succeededSent,
    failed: failedRecent,
    queued: counts?.queued ?? 0,
    retryableCount: Math.min(counts?.retryable ?? 0, 50),
    successRate: totalSent ? Math.round((succeededSent / totalSent) * 100) : 0,
    tabCounts,
    tabTotal,
    safePage,
  };
}

/**
 * Make one failed retry row due now. The retry executor sends it on its next run (or on
 * {@link retryFailedDeliveries}); nothing is sent here, so this cannot race the executor into a
 * double send. An exhausted row gets exactly one more attempt per admin request.
 */
export async function retryDeliveryLog(orgId: string, id: string) {
  const row = await dbAdmin.query.emailRetries.findFirst({
    where: and(eq(emailRetries.orgId, orgId), eq(emailRetries.id, id)),
  });
  if (!row) throw new EmailAdminError("not_found", "Email retry not found");
  if (!(REQUEUEABLE as readonly string[]).includes(row.status))
    throw new EmailAdminError(
      row.status === "in_progress" || row.status === "delivered" ? "conflict" : "validation",
      row.status === "in_progress" || row.status === "delivered"
        ? "Email is no longer retryable"
        : "Permanent email failures cannot be retried",
    );
  if (!row.html) throw new EmailAdminError("validation", "Email has no stored content to re-send");
  const [claimed] = await dbAdmin
    .update(emailRetries)
    .set({
      status: "pending",
      nextRetryAt: new Date().toISOString(),
      retryCount: Math.min(row.retryCount, MAX_RETRIES - 1),
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(emailRetries.orgId, orgId),
        eq(emailRetries.id, id),
        eq(emailRetries.status, row.status),
        eq(emailRetries.retryCount, row.retryCount),
      ),
    )
    .returning({ id: emailRetries.id });
  if (!claimed) throw new EmailAdminError("conflict", "Email retry was already claimed");
  return { success: true as const };
}

/** Run this camp's due retry rows through the retry executor now. */
export async function retryFailedDeliveries(orgId: string) {
  const { attempted } = await processDueRetries(orgId, { deadlineAt: Date.now() + MANUAL_RUN_BUDGET_MS });
  const [left] = await dbAdmin
    .select({ total: count() })
    .from(emailRetries)
    .where(and(eq(emailRetries.orgId, orgId), eq(emailRetries.status, "pending")));
  return { retried: attempted, skipped: Number(left?.total ?? 0) };
}

/** Stop a queued row from being sent. In-flight (`in_progress`) rows cannot be dismissed. */
export async function dismissDeliveryLog(orgId: string, id: string) {
  const [row] = await dbAdmin
    .update(emailRetries)
    .set({ status: "dead", lastSmtpMessage: "Dismissed by an admin", updatedAt: new Date().toISOString() })
    .where(and(eq(emailRetries.orgId, orgId), eq(emailRetries.id, id), eq(emailRetries.status, "pending")))
    .returning({ id: emailRetries.id });
  if (!row) throw new EmailAdminError("conflict", "Email not found or no longer queued");
  return { success: true as const };
}
