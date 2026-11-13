import { excludeDraftEventRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema/shelters";
import { shiftTypes } from "@playa-os/db/schema/shifts";
import { and, asc, eq } from "drizzle-orm";

import type { PaymentReadScope } from "../payments/read-scope";
import type { MemberReadContext } from "./bootstrap";

/**
 * The member-safe directory filter options (playa-0i3qp.11.4.9). The caller resolves `scope`, so
 * this never reads the active camp year itself (ADR-132).
 *
 * - With `scope.eventId`, the self shelter is the confirmed assignment in that event's shelters, so
 *   a shelter in another event of the same year never counts.
 * - Without it, the self shelter is matched by `scope.year` alone, as before: a shelter that also
 *   belongs to an event of that year still counts. This is a recorded product decision
 *   (playa-0i3qp.11.4.9) and a deliberate exception to the annual-rows rule (playa-0i3qp.11.100):
 *   keep it until that decision is revisited, even though other annual readers use `annualRows`.
 * - `hideDraftEvents` is for a caller who may not see drafts (ADR-128, playa-0i3qp.11.127). A year
 *   whose only event is a draft resolves to the annual scope for them, and that event's shelter keeps
 *   its year, so the annual match leaves draft-event shelters out. Annual shelters and shelters of
 *   visible events of the year still count (#2517 review round 2).
 *
 * Shift types are organization-wide in either scope.
 */
export async function getMemberDirectoryOptions(
  { orgId, profileId }: MemberReadContext,
  scope: PaymentReadScope,
  options: { hideDraftEvents?: boolean } = {},
) {
  const shelterScope = scope.eventId
    ? eq(shelters.eventId, scope.eventId)
    : and(eq(shelters.year, scope.year), options.hideDraftEvents ? excludeDraftEventRows(shelters, orgId) : undefined);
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
          shelterScope,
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
  return { year: scope.year, myShelterId: assignments[0]?.shelterId ?? null, shiftTypes: types };
}
