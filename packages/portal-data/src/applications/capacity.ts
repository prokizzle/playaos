import { dbAdmin } from "@playa-os/db/client";
import { applications } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";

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

export async function getApprovedApplicationCount(
  orgId: string,
  db: CapacityReader = dbAdmin,
  year = new Date().getFullYear(),
): Promise<number> {
  const result = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(applications)
    .where(and(eq(applications.orgId, orgId), eq(applications.year, year), eq(applications.status, "approved")));

  return result[0]?.count ?? 0;
}

export function getApplicationCapacity(current: number, limit = getCampCapacity()): ApplicationCapacity {
  if (limit <= 0) return { atCapacity: false, current: 0, limit: 0 };

  return { atCapacity: current >= limit, current, limit };
}

export async function getApplicationCapacityForOrg(
  orgId: string,
  db: CapacityReader = dbAdmin,
  year = new Date().getFullYear(),
): Promise<ApplicationCapacity> {
  const limit = getCampCapacity();
  if (limit <= 0) return getApplicationCapacity(0, limit);

  return getApplicationCapacity(await getApprovedApplicationCount(orgId, db, year), limit);
}
