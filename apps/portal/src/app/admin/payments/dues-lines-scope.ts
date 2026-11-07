import { duesPayments } from "@playa-os/db/schema";
import type { PaymentReadScope } from "@playa-os/portal-data/payments/read-scope";
import { and, eq, isNull, type SQL } from "drizzle-orm";

/**
 * The dues lines that belong to `scope`: the event's lines, or the year's annual
 * (`event_id IS NULL`) lines. Event lines store no year, and backfilled ones keep their year only as
 * provenance, so the year alone never separates the two ledgers (playa-0i3qp.29, ADR-132).
 */
export function duesLinesInScope(scope: PaymentReadScope): SQL {
  return scope.eventId
    ? eq(duesPayments.eventId, scope.eventId)
    : (and(eq(duesPayments.year, scope.year), isNull(duesPayments.eventId)) as SQL);
}
