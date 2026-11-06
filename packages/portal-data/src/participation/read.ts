/**
 * Read a member's event participation in `member_camp_years` vocabulary (ADR-128, ADR-132).
 *
 * The event side keeps the annual columns on `event_participations` and `camp_participation_details`
 * (see `field-map.ts`). Reading them back under the annual names lets the event and annual paths
 * share one response shape, so the admin detail and edit log do not change shape per scope.
 */

import type { Tx } from "@playa-os/db";
import type { dbAdmin } from "@playa-os/db/client";
import { campParticipationDetails, eventParticipations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  ANNUAL_TO_CAMP_DETAILS,
  ANNUAL_TO_PARTICIPATION,
  type AnnualEventField,
} from "./field-map";

type Reader = Tx | typeof dbAdmin;

/** Every mapped field, under its annual name. Missing details read as null. */
export type EventParticipationFields = Record<AnnualEventField, unknown>;

const selection = {
  ...Object.fromEntries(
    ANNUAL_PARTICIPATION_FIELDS.map((field) => [field, eventParticipations[ANNUAL_TO_PARTICIPATION[field]]]),
  ),
  ...Object.fromEntries(
    ANNUAL_CAMP_DETAILS_FIELDS.map((field) => [field, campParticipationDetails[ANNUAL_TO_CAMP_DETAILS[field]]]),
  ),
};

/** The member's participation in the event, or null when they have none. */
export async function readEventParticipationFields(
  db: Reader,
  ids: { orgId: string; eventId: string; profileId: string },
): Promise<EventParticipationFields | null> {
  const [row] = await db
    .select(selection)
    .from(eventParticipations)
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.orgId, eventParticipations.orgId),
        eq(campParticipationDetails.eventId, eventParticipations.eventId),
        eq(campParticipationDetails.participationId, eventParticipations.id),
      ),
    )
    .where(
      and(
        eq(eventParticipations.orgId, ids.orgId),
        eq(eventParticipations.eventId, ids.eventId),
        eq(eventParticipations.profileId, ids.profileId),
      ),
    )
    .limit(1);
  return (row as EventParticipationFields | undefined) ?? null;
}
