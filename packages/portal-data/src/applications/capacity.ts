import type { dbAdmin } from "@playa-os/db/client";
import { applications } from "@playa-os/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";

/**
 * One resolved scope (ADR-132): an event's applications (`eventId`), or a year's on the annual path
 * (`year` alone). An event scope needs no year, so an undated event still has a capacity.
 */
export type ApplicationCountScope = { eventId: string; year?: number } | { eventId?: undefined; year: number };

export interface ApplicationCapacity {
  atCapacity: boolean;
  current: number;
  limit: number;
}

export function getCampCapacity(): number {
  const capacity = parseInt(process.env.CAMP_CAPACITY || "0", 10);
  return Number.isFinite(capacity) && capacity > 0 ? capacity : 0;
}

/**
 * Minimal reader shape shared by `dbAdmin` and a transaction handle, so the
 * capacity count can run inside the same transaction that holds the org lock.
 */
type CapacityReader = Pick<typeof dbAdmin, "select">;

/**
 * Approved applications in one resolved scope (ADR-132): an event's applications, or a year's on the
 * annual path. The caller resolves the scope; there is no clock default.
 */
export async function getApprovedApplicationCount(
  orgId: string,
  db: CapacityReader,
  scope: ApplicationCountScope,
): Promise<number> {
  // The annual path counts only annual (`event_id IS NULL`) rows: event-owned applications keep
  // their year, and counting them would let another event's approvals fill the annual cap.
  const inScope =
    scope.eventId !== undefined
      ? eq(applications.eventId, scope.eventId)
      : and(eq(applications.year, scope.year), isNull(applications.eventId));
  const result = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(applications)
    .where(and(eq(applications.orgId, orgId), inScope, eq(applications.status, "approved")));

  return result[0]?.count ?? 0;
}

export function getApplicationCapacity(current: number, limit = getCampCapacity()): ApplicationCapacity {
  if (limit <= 0) return { atCapacity: false, current: 0, limit: 0 };

  return { atCapacity: current >= limit, current, limit };
}

export async function getApplicationCapacityForOrg(
  orgId: string,
  db: CapacityReader,
  scope: ApplicationCountScope,
): Promise<ApplicationCapacity> {
  const limit = getCampCapacity();
  if (limit <= 0) return getApplicationCapacity(0, limit);

  return getApplicationCapacity(await getApprovedApplicationCount(orgId, db, scope), limit);
}
