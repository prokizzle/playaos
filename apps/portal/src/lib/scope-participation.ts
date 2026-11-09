import "server-only";

import type { memberCampYears } from "@playa-os/db/schema";
import type { AnnualEventField } from "@playa-os/portal-data/participation/field-map";
import {
  readMemberEventParticipationFields,
  readMemberYearParticipationFields,
} from "@playa-os/portal-data/participation/member-profile-read";

import type { RenderableEventScope } from "./request-event-scope";

/** A member's participation fields, under the `member_camp_years` names on both paths. */
export type ScopeParticipation = Partial<Pick<typeof memberCampYears.$inferSelect, AnnualEventField>>;

/**
 * A member's participation in the scope (ADR-132, playa-0i3qp.11.2.20), read as the member's own
 * profile page reads it (`load-profile.ts`): event A's participation, with the annual values the
 * main-event mirror would carry on the next save, or the annual year's `member_camp_years` row.
 * The admin full edit saves through the same mirror, so reading the carried values keeps a value
 * held only on the annual row from rendering blank and being overwritten. Null when the member
 * has none. The server clock is never consulted.
 */
export async function readScopeParticipation(
  orgId: string,
  scope: RenderableEventScope,
  profileId: string,
): Promise<ScopeParticipation | null> {
  const fields =
    scope.kind === "annual"
      ? await readMemberYearParticipationFields({ orgId, profileId, year: scope.year })
      : await readMemberEventParticipationFields({ orgId, eventId: scope.event.id, profileId }, scope.year);
  return fields as ScopeParticipation | null;
}
