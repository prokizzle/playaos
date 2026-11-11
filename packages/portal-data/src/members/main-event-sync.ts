import type { Tx } from "@playa-os/db";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import {
  lockMemberYear,
  mirrorYearToMainEvent,
  type ParticipationPatch,
  type PreEditYearRow,
} from "../participation/mirror";
import { writeAnnualMirror } from "../participation/write";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";

export { lockMainEventsInOrder, lockMemberYear, type PreEditYearRow } from "../participation/mirror";
export { lockOrgKeyShare } from "../participation/org-lock";

type AnnualYearPatch = Parameters<typeof writeAnnualMirror>[2];

/** Annual fields an admin member edit mirrors onto the year's main event (ADR-132, playa-0i3qp.24). */
export type MainEventYearPatch = Pick<
  ParticipationPatch,
  "attendanceResponse" | "arrivalDate" | "departureDate" | "wantsBikeRental" | "bikeTypePreference"
> & { bikeTypePreference?: "ebike" | "pedal" | null };

/**
 * Locks in the order every member writer uses: the org-scoped profile row (FOR UPDATE), then the
 * member-year advisory lock (`lockMemberYear`), then the member's annual row for `year` (FOR
 * UPDATE). The pre-edit snapshot a writer hands to syncMainEventParticipation then matches the row
 * its annual write overwrites, even under concurrent edits. Undefined when the member has no row
 * for the year yet; the advisory lock still serializes that case.
 *
 * The profile lock comes first because inserting a missing annual row takes a foreign-key KEY
 * SHARE lock on the profile. A writer holding the advisory lock would then wait for a self-profile
 * save that holds the profile row and waits for the advisory lock: a deadlock.
 */
export async function lockAnnualYearRow(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
): Promise<typeof memberCampYears.$inferSelect | undefined> {
  await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .for("update");
  await lockMemberYear(tx, { orgId, profileId, year });
  const [row] = await tx
    .select()
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.userId, profileId), eq(memberCampYears.year, year)))
    .for("update")
    .limit(1);
  return row;
}

/**
 * Mirrors an admin's annual edit onto the year's main event. Kept for the admin member edit;
 * the rules live in the shared participation writer (`mirrorYearToMainEvent`). An admin edit to
 * the annual record never creates an event participation. When the event is written, the annual
 * row then takes the event's resulting values under the patch, so the annual write's fresh
 * `updated_at` never lets an untouched stale annual value win over the event later.
 *
 * The caller holds `lockMemberYear` (directly or through `lockAnnualYearRow`) and has already
 * written `annualPatch` to the annual row. `annualPatch` is the whole submitted annual patch, which
 * can hold fields the event never receives (transport, tickets). It wins in the final reconcile so
 * the event snapshot never overwrites a value the caller just saved. It defaults to `patch`.
 *
 * When the event participation is written (for example, attendance answered "not attending"), the
 * member's seats on that event's future shifts are released in the same transaction, after the
 * mirror's participation lock, like every other participation writer (playa-0i3qp.5). The release
 * runs last, after the annual upsert, because every write that checks a foreign key must come before
 * the shift locks. A caller that writes more rows afterwards passes `deferSeatRelease`, gets back
 * the event id, and calls `releaseEventShiftSeats` itself after its last such write.
 */
export async function syncMainEventParticipation(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
  patch: MainEventYearPatch,
  before?: PreEditYearRow,
  annualPatch: AnnualYearPatch = patch,
  options: { deferSeatRelease?: boolean } = {},
): Promise<string | null> {
  const { event, snapshot } = await mirrorYearToMainEvent(tx, { orgId, profileId, year }, patch, {
    before,
    create: false,
  });
  if (snapshot) await writeAnnualMirror(tx, { orgId, profileId, year }, { ...snapshot, ...annualPatch });
  if (event.status !== "written") return null;
  if (options.deferSeatRelease) return event.eventId;
  await releaseEventShiftSeats(tx, { orgId, eventId: event.eventId, profileId });
  return null;
}
