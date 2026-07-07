import { dbAdmin } from "@playa-os/db/client";
import { emailLogs, suppressedAddresses } from "@playa-os/db/schema";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";

import { parseDateBoundaries } from "../delivery/delivery-filters-helpers";

export interface StatusCountRow {
  emailType: string;
  status: string;
  count: number;
}

export interface DeliveryTypeRow {
  emailType: string;
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
}

export interface DeliveryStats {
  total: number;
  delivered: number;
  bounced: number;
  complained: number;
  deferred: number;
  deliveryRate: number;
  bounceRate: number;
  complaintRate: number;
  byType: DeliveryTypeRow[];
}

/** Pure reducer over GROUP BY (email_type, status) count rows.
 *  bounce = status "bounced" (permanent) only; "deferred" (transient) is not a hard bounce. */
export function computeDeliveryStats(rows: StatusCountRow[]): DeliveryStats {
  const totals = { total: 0, delivered: 0, bounced: 0, complained: 0, deferred: 0 };
  const byTypeMap = new Map<string, DeliveryTypeRow>();

  for (const r of rows) {
    totals.total += r.count;
    if (r.status === "delivered") totals.delivered += r.count;
    else if (r.status === "bounced") totals.bounced += r.count;
    else if (r.status === "complained") totals.complained += r.count;
    else if (r.status === "deferred") totals.deferred += r.count;

    const t = byTypeMap.get(r.emailType) ?? {
      emailType: r.emailType,
      sent: 0,
      delivered: 0,
      bounced: 0,
      complained: 0,
    };
    t.sent += r.count;
    if (r.status === "delivered") t.delivered += r.count;
    else if (r.status === "bounced") t.bounced += r.count;
    else if (r.status === "complained") t.complained += r.count;
    byTypeMap.set(r.emailType, t);
  }

  const rate = (n: number) => (totals.total > 0 ? n / totals.total : 0);
  return {
    ...totals,
    deliveryRate: rate(totals.delivered),
    bounceRate: rate(totals.bounced),
    complaintRate: rate(totals.complained),
    byType: [...byTypeMap.values()].sort((a, b) => b.sent - a.sent),
  };
}

const DEFAULT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Aggregate email_logs delivery outcomes for an org over a date window (default last 30 days).
 *  Rows with a null sent_at are excluded by the range bound. */
export async function getEmailDeliveryStats(
  orgId: string,
  range: { from?: string; to?: string },
): Promise<DeliveryStats> {
  const { fromIso, toIso } = parseDateBoundaries(range.from, range.to);
  const from = fromIso ?? new Date(Date.now() - DEFAULT_WINDOW_MS).toISOString();

  const conditions = [eq(emailLogs.orgId, orgId), gte(emailLogs.sentAt, from)];
  if (toIso) conditions.push(lte(emailLogs.sentAt, toIso));

  const rows = await dbAdmin
    .select({
      emailType: emailLogs.emailType,
      status: emailLogs.status,
      count: sql<number>`count(*)::int`,
    })
    .from(emailLogs)
    .where(and(...conditions))
    .groupBy(emailLogs.emailType, emailLogs.status);

  return computeDeliveryStats(rows as StatusCountRow[]);
}

export interface SuppressionRow {
  address: string;
  reason: string;
  suppressedAt: string;
}

/** Most-recently suppressed addresses for the org. */
export async function getRecentSuppressions(orgId: string, limit = 20): Promise<SuppressionRow[]> {
  return dbAdmin
    .select({
      address: suppressedAddresses.address,
      reason: suppressedAddresses.reason,
      suppressedAt: suppressedAddresses.suppressedAt,
    })
    .from(suppressedAddresses)
    .where(eq(suppressedAddresses.orgId, orgId))
    .orderBy(desc(suppressedAddresses.suppressedAt))
    .limit(limit);
}
