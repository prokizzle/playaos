import type { Tx } from "@playa-os/db";
import { scholarships } from "@playa-os/db/schema";
import { and, eq, isNull, or, type SQL } from "drizzle-orm";

/** The part of a refunded dues line that says whose scholarship it used, and for which ledger. */
export interface RefundedDuesLine {
  userId: string | null;
  eventId: string | null;
  year: number | null;
}

/**
 * The scholarship a refunded dues line used (playa-0i3qp.11.4.6).
 *
 * An event line used that event's scholarship. An annual line (no event) used the annual
 * scholarship of its year, never an event's scholarship that shares the year. A line with neither
 * names no scholarship, so a refund of it resets none: the year is never inferred from a payment
 * date or the clock. The recipient is the line's member, who differs from the payer when someone
 * pays on another member's behalf.
 *
 * `apply_givebutter_refund` (supabase/migrations/20261109170000_payment_event_scholarship_scope.sql)
 * applies the same rule in SQL. Change both together.
 */
export function scholarshipScopeOfLine(line: RefundedDuesLine): SQL | undefined {
  if (!line.userId) return undefined;
  if (line.eventId) return and(eq(scholarships.userId, line.userId), eq(scholarships.eventId, line.eventId));
  if (line.year === null) return undefined;
  return and(eq(scholarships.userId, line.userId), isNull(scholarships.eventId), eq(scholarships.year, line.year));
}

function lineKey(line: RefundedDuesLine): string {
  return `${line.userId}|${line.eventId ?? ""}|${line.eventId ? "" : line.year}`;
}

/** Resets each used scholarship that the refunded dues lines consumed back to assigned. */
export async function reverseRefundedScholarships(
  tx: Pick<Tx, "update">,
  orgId: string,
  lines: readonly RefundedDuesLine[],
): Promise<void> {
  const scopes = new Map<string, SQL>();
  for (const line of lines) {
    const scope = scholarshipScopeOfLine(line);
    if (scope) scopes.set(lineKey(line), scope);
  }
  if (scopes.size === 0) return;
  await tx
    .update(scholarships)
    .set({ status: "assigned", usedAt: null })
    .where(and(eq(scholarships.orgId, orgId), eq(scholarships.status, "used"), or(...scopes.values())));
}
