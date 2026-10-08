import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import { ShiftAdminOperationError } from "./admin-operations";

export async function getShiftPlannerData(orgId: string, requestedYear?: number) {
  const year = requestedYear ?? (await getActiveYear(orgId))?.year;
  if (!year) throw new ShiftAdminOperationError("conflict", "No active camp year");
  const [members, yearRows, shelterRows, assignments] = await Promise.all([
    dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
        email: profiles.email,
        dietaryRestrictions: profiles.dietaryRestrictions,
        shiftCapabilities: profiles.shiftCapabilities,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          eq(profiles.status, "active"),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
        ),
      ),
    dbAdmin
      .select()
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year))),
    dbAdmin
      .select({ id: shelters.id, name: shelters.name, shelterType: shelters.shelterType })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), eq(shelters.year, year))),
    dbAdmin
      .select({ memberId: shelterAssignments.userId, shelterId: shelterAssignments.shelterId })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
      .where(and(eq(shelterAssignments.orgId, orgId), eq(shelters.year, year))),
  ]);
  const dates = new Map(yearRows.map((row) => [row.userId, row]));
  const normalizedShelters = shelterRows.map((row) => ({ ...row, name: row.name || "Unnamed shelter" }));
  const sheltersById = new Map(normalizedShelters.map((row) => [row.id, row]));
  return {
    year,
    shelters: normalizedShelters,
    members: members.map((member) => ({
      ...member,
      name: member.name || "Unknown",
      arrivalDate: dates.get(member.id)?.arrivalDate ?? null,
      departureDate: dates.get(member.id)?.departureDate ?? null,
      shelters: assignments
        .filter((assignment) => assignment.memberId === member.id)
        .flatMap((assignment) => {
          const shelter = sheltersById.get(assignment.shelterId);
          return shelter ? [shelter] : [];
        }),
    })),
  };
}
