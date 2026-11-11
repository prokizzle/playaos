import { InvalidMemberError, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { lockOrgKeyShare } from "./org-lock";
import { writeParticipation } from "./write";

/** The ticket and vehicle-pass fields an annual (year-scoped) REST write may set. */
export type YearTicketFields = Partial<
  Pick<
    typeof memberCampYears.$inferInsert,
    "ticketStatus" | "ticketConfirmationNumber" | "vehiclePassStatus" | "vehiclePassConfirmation"
  >
>;

/**
 * Write a member's ticket and vehicle-pass fields for a year with no event scope (playa-0i3qp.11.5.9).
 *
 * The write goes through the shared participation writer in year scope, so it takes the member-year
 * lock like every other annual writer and mirrors the fields onto the year's main event when the
 * year has exactly one. It never creates an event participation. Returns the member's annual row
 * after the write, for the REST response.
 *
 * Throws `InvalidMemberError` when the member is not a profile in `orgId`. The check runs after the
 * org lock and takes the profile row FOR UPDATE, the order `writeParticipation` itself uses.
 */
export async function writeYearTicketFields(
  orgId: string,
  memberId: string,
  year: number,
  fields: YearTicketFields,
): Promise<typeof memberCampYears.$inferSelect> {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const [member] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)))
      .for("update");
    if (!member) throw new InvalidMemberError();
    await writeParticipation(tx as unknown as Tx, { orgId, profileId: memberId, scope: { year } }, fields, {
      create: false,
    });
    const [row] = await tx
      .select()
      .from(memberCampYears)
      .where(
        and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.userId, memberId), eq(memberCampYears.year, year)),
      )
      .limit(1);
    if (!row) throw new Error("Camp-year write returned no row");
    return row;
  });
}
