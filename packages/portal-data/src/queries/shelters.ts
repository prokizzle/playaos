import { dbAdmin } from "@playa-os/db/client";
import {
  rvAmperageTotals,
  shelterAssignments,
  shelterOccupancy,
  shelters,
  shelterTypeDistribution,
} from "@playa-os/db/schema";
import { and, eq, type SQL } from "drizzle-orm";

type ShelterType = "rv" | "shiftpod" | "tent" | "hexayurt" | "other";

type ShelterFilters = {
  ownerId?: string;
  shelterType?: ShelterType;
  year?: number;
};

type ShelterAssignmentFilters = {
  shelterId?: string;
  userId?: string;
};

/**
 * Get a shelter by ID.
 */
export async function getShelterById(id: string, orgId: string) {
  return dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, id), eq(shelters.orgId, orgId)),
    with: {
      profile_ownerUserId: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
}

/**
 * Get a shelter by owner user ID.
 */
export async function getShelterByOwnerId(ownerId: string, orgId: string, year?: number) {
  const conditions: SQL[] = [eq(shelters.ownerUserId, ownerId), eq(shelters.orgId, orgId)];

  if (year) {
    conditions.push(eq(shelters.year, year));
  }

  return dbAdmin.query.shelters.findFirst({
    where: and(...conditions),
  });
}

/**
 * List shelters with optional filters.
 */
export async function listShelters(orgId: string, filters: ShelterFilters = {}) {
  const conditions: SQL[] = [eq(shelters.orgId, orgId)];

  if (filters.ownerId) {
    conditions.push(eq(shelters.ownerUserId, filters.ownerId));
  }
  if (filters.shelterType) {
    conditions.push(eq(shelters.shelterType, filters.shelterType));
  }
  if (filters.year) {
    conditions.push(eq(shelters.year, filters.year));
  }

  return dbAdmin.query.shelters.findMany({
    where: and(...conditions),
    with: {
      profile_ownerUserId: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
}

/**
 * Get shelter assignment for a user.
 */
export async function getShelterAssignment(userId: string, orgId: string) {
  return dbAdmin.query.shelterAssignments.findFirst({
    where: and(eq(shelterAssignments.userId, userId), eq(shelterAssignments.orgId, orgId)),
    with: {
      shelter: {
        columns: { id: true, name: true, shelterType: true },
      },
    },
  });
}

/**
 * List shelter assignments with optional filters.
 */
export async function listShelterAssignments(orgId: string, filters: ShelterAssignmentFilters = {}) {
  const conditions: SQL[] = [eq(shelterAssignments.orgId, orgId)];

  if (filters.shelterId) {
    conditions.push(eq(shelterAssignments.shelterId, filters.shelterId));
  }
  if (filters.userId) {
    conditions.push(eq(shelterAssignments.userId, filters.userId));
  }

  return dbAdmin.query.shelterAssignments.findMany({
    where: and(...conditions),
    with: {
      profile: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
}

/**
 * Get shelter occupancy view data.
 * This view shows shelters with their occupants.
 */
export async function getShelterOccupancy(orgId: string, shelterId?: string) {
  const conditions: SQL[] = [eq(shelterOccupancy.orgId, orgId)];

  if (shelterId) {
    conditions.push(eq(shelterOccupancy.shelterId, shelterId));
  }

  return dbAdmin
    .select()
    .from(shelterOccupancy)
    .where(and(...conditions));
}

/**
 * Get shelter occupancy grouped by shelter type, for summary cards with a per-shelter
 * occupant drill-down (PLA-216). Derived from getShelterOccupancy rather than a second
 * query against shelterTypeDistribution, since the per-shelter rows already carry
 * everything needed to compute the per-type totals.
 */
export async function getShelterOccupancySummaryByType(orgId: string) {
  const rows = await getShelterOccupancy(orgId);

  const sheltersByType = new Map<string, typeof rows>();
  for (const row of rows) {
    const type = row.shelterType ?? "other";
    const bucket = sheltersByType.get(type);
    if (bucket) {
      bucket.push(row);
    } else {
      sheltersByType.set(type, [row]);
    }
  }

  return [...sheltersByType.entries()]
    .map(([type, shelters]) => ({
      type,
      shelterCount: shelters.length,
      occupantCount: shelters.reduce((sum, s) => sum + (s.occupantCount ?? 0), 0),
      shelters,
    }))
    .sort((a, b) => b.shelterCount - a.shelterCount);
}

/**
 * Get RV amperage totals view data.
 */
export async function getRvAmperageTotals(orgId: string) {
  return dbAdmin.select().from(rvAmperageTotals).where(eq(rvAmperageTotals.orgId, orgId));
}

/**
 * Get shelter type distribution view data.
 */
export async function getShelterTypeDistribution(orgId: string) {
  return dbAdmin.select().from(shelterTypeDistribution).where(eq(shelterTypeDistribution.orgId, orgId));
}
