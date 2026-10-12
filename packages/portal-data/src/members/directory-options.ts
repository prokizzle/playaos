import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema/shelters";
import { shiftTypes } from "@playa-os/db/schema/shifts";
import { and, asc, eq } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import type { MemberReadContext } from "./bootstrap";

export class MissingDirectoryCampYearError extends Error {}

export async function getMemberDirectoryOptions({ orgId, profileId }: MemberReadContext) {
  const active = await getActiveYear(orgId);
  if (!active) throw new MissingDirectoryCampYearError("No active camp year configured");
  const [assignments, types] = await Promise.all([
    dbAdmin
      .select({ shelterId: shelters.id })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.userId, profileId),
          eq(shelterAssignments.status, "confirmed"),
          eq(shelters.year, active.year),
        ),
      )
      .orderBy(asc(shelters.id))
      .limit(1),
    dbAdmin
      .select({ id: shiftTypes.id, name: shiftTypes.name })
      .from(shiftTypes)
      .where(eq(shiftTypes.orgId, orgId))
      .orderBy(asc(shiftTypes.name), asc(shiftTypes.id)),
  ]);
  return { year: active.year, myShelterId: assignments[0]?.shelterId ?? null, shiftTypes: types };
}
