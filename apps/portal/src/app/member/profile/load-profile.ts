import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import {
  isEventCampLogisticsEnabled,
  loadEventCapabilityContext,
} from "@playa-os/portal-data/members/event-requirement-status";
import {
  type MemberParticipationFields,
  readMemberEventParticipationFields,
  readMemberYearParticipationFields,
} from "@playa-os/portal-data/participation/member-profile-read";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { and, eq } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

import type { Profile } from "./profile.types";
import { type CampYearCamelRow, mergeProfileWithCampYear } from "./profile-transforms";

/**
 * The member's profile merged with the participation values of the scope the page rendered
 * (ADR-132). Not a Server Action: the scope comes from the page's own `getRequestEventScope`,
 * never from the browser.
 *
 * - Event: that event's participation, with the year's annual values carried onto the main event
 *   exactly as a save would carry them (`readMemberEventParticipationFields`), so a value held
 *   only on the annual row is shown, sent back and kept rather than overwritten with a blank.
 * - Annual: the member's annual row for `scope.year`.
 *
 * The annual reads go through `@playa-os/portal-data/participation/member-profile-read`, never
 * the clock or the legacy camp-year helpers.
 */
export async function loadProfileForScope(
  ctx: { orgId: string; profileId: string },
  scope: RenderableEventScope,
): Promise<Profile | null> {
  const { orgId, profileId } = ctx;
  const [profile, yearsAttended] = await Promise.all([
    dbAdmin.query.profiles.findFirst({ where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)) }),
    getYearsAttended(profileId, orgId),
  ]);
  if (!profile) return null;

  if (scope.kind === "annual") {
    const annual = await readMemberYearParticipationFields({ orgId, profileId, year: scope.year });
    return mergeProfileWithCampYear(profile, asCampYearRow(annual), yearsAttended);
  }

  const [fields, capability] = await Promise.all([
    readMemberEventParticipationFields({ orgId, eventId: scope.event.id, profileId }, scope.year),
    loadEventCapabilityContext(orgId, scope.event.id),
  ]);
  return {
    ...mergeProfileWithCampYear(profile, asCampYearRow(fields), yearsAttended),
    camp_logistics_enabled: isEventCampLogisticsEnabled(capability),
    event_name: scope.event.name,
  };
}

/**
 * The reader returns every annual column under its Drizzle name with its column's value type;
 * `CampYearCamelRow` names the subset the form reads.
 */
function asCampYearRow(fields: MemberParticipationFields | null): CampYearCamelRow | null {
  if (fields === null) return null;
  const known: Partial<MemberParticipationFields> = fields;
  return known as CampYearCamelRow;
}
