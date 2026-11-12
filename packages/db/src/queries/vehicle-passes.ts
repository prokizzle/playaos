import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberCampYears } from "../schema/camp-years";

type VehiclePassFilters = {
  /**
   * The camp year (required): `member_camp_years` has no event_id, so the year is the row's whole
   * scope, and callers resolve the request scope first (an event reads its participations instead).
   */
  year: number;
  /** Filter by vehicle pass status. */
  vehiclePassStatus?: NonNullable<(typeof memberCampYears.$inferSelect)["vehiclePassStatus"]>;
  /** Filter to a single member. */
  userId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

const VEHICLE_PASS_COLUMNS = {
  id: true,
  orgId: true,
  userId: true,
  year: true,
  vehiclePassStatus: true,
  vehiclePassConfirmation: true,
} as const;

/** List member vehicle-pass rows (member_camp_years), scoped to org. */
export async function listVehiclePasses(orgId: string, filters: VehiclePassFilters) {
  const conditions: SQL[] = [eq(memberCampYears.orgId, orgId)];

  conditions.push(eq(memberCampYears.year, filters.year));
  if (filters.vehiclePassStatus !== undefined) {
    conditions.push(eq(memberCampYears.vehiclePassStatus, filters.vehiclePassStatus));
  }
  if (filters.userId !== undefined) conditions.push(eq(memberCampYears.userId, filters.userId));

  return dbAdmin.query.memberCampYears.findMany({
    where: and(...conditions),
    columns: VEHICLE_PASS_COLUMNS,
    orderBy: [memberCampYears.year, memberCampYears.userId],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single vehicle-pass row by member_camp_years id, scoped to org. */
export async function getVehiclePassById(id: string, orgId: string) {
  return dbAdmin.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.id, id), eq(memberCampYears.orgId, orgId)),
    columns: VEHICLE_PASS_COLUMNS,
  });
}
