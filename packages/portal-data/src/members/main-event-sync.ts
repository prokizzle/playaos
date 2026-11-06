import type { Tx } from "@playa-os/db";

import { mirrorYearToMainEvent, type ParticipationPatch, type PreEditYearRow } from "../participation/mirror";
import { upsertCampYear } from "../queries/camp-years";

export { lockMemberYear, type PreEditYearRow } from "../participation/mirror";

/** Annual fields an admin member edit mirrors onto the year's main event (ADR-132, playa-0i3qp.24). */
export type MainEventYearPatch = Pick<
  ParticipationPatch,
  "attendanceResponse" | "arrivalDate" | "departureDate" | "wantsBikeRental" | "bikeTypePreference"
> & { bikeTypePreference?: "ebike" | "pedal" | null };

/**
 * Mirrors an admin's annual edit onto the year's main event. Kept for the admin member edit;
 * the rules live in the shared participation writer (`mirrorYearToMainEvent`). An admin edit to
 * the annual record never creates an event participation. When the event is written, the annual
 * row then takes the event's resulting values under the patch, so the annual write's fresh
 * `updated_at` never lets an untouched stale annual value win over the event later.
 *
 * The caller holds `lockMemberYear` and has already written `patch` to the annual row.
 */
export async function syncMainEventParticipation(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
  patch: MainEventYearPatch,
  before?: PreEditYearRow,
): Promise<void> {
  const { snapshot } = await mirrorYearToMainEvent(tx, { orgId, profileId, year }, patch, { before, create: false });
  if (snapshot) await upsertCampYear(profileId, year, orgId, { ...snapshot, ...patch }, tx);
}
