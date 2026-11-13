"use server";

import type { MemberProfileDetails, MemberSelfProfilePatch } from "@playaos/api-client";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";
import { parsePageScope, parseRenderedYear, serverYearForScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";

const STALE_YEAR_MESSAGE = "The camp year changed. Reload your profile before saving annual details.";

type MemberDomains = Awaited<ReturnType<typeof requirePlayaosMember>>["domains"];

/**
 * The editor's actions take the scope the profile page rendered for (playa-0i3qp.11.140), bound by
 * the form. It arrives from the client, so it is parsed again here. `undefined` is the
 * configured-year page, which reads and writes exactly as before event selection.
 */
export async function loadMemberProfile(renderedScope: unknown): Promise<Result<MemberProfileDetails>> {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(renderedScope);
      const { domains } = await requirePlayaosMember();
      if (scope) return domains.members.getSelfProfileDetails(scope.year, scope.eventId);
      const year = await domains.members.getSelfProfileYear();
      return domains.members.getSelfProfileDetails(year);
    },
    { action: "loadMemberProfile" },
  );
}

export async function saveMemberProfile(
  renderedScope: unknown,
  renderedYear: unknown,
  patch: MemberSelfProfilePatch,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(renderedScope);
      const { domains, member } = await requirePlayaosMember();
      if (scope) {
        if (patch.campYear !== undefined) await assertEventYearUnchanged(domains, scope, renderedYear, patch.year);
        await saveInEvent(domains, member.id, scope, patch);
      } else {
        const year = await domains.members.getSelfProfileYear();
        if (patch.campYear !== undefined && patch.year !== year) throw new ValidationError(STALE_YEAR_MESSAGE);
        await domains.members.patchSelfProfile(member.id, {
          profile: patch.profile,
          campYear: patch.campYear,
          yearsAttended: patch.yearsAttended,
          year,
        });
      }
      invalidate.memberProfile();
      identifyFromDb(member.id);
      track(member.id, EVENTS.PROFILE_UPDATED);
    },
    { action: "saveMemberProfile" },
  );
}

/**
 * The rendered year, checked against the server's year for the scope now (#2522 review, r4563613261).
 * The rendered year and the patch's year both come from the client, so comparing them proves nothing:
 * the year is read fresh with the same call and the whole scope the page used (r4563980212), and a page
 * rendered for another year is refused before anything is written. The PATCH sends the original
 * selection.
 */
async function assertEventYearUnchanged(
  domains: MemberDomains,
  scope: EventSelectionScope,
  renderedYear: unknown,
  patchYear: number | undefined,
): Promise<void> {
  const rendered = parseRenderedYear(renderedYear);
  const year = await serverYearForScope(domains, scope);
  if (year !== rendered || patchYear !== rendered) throw new ValidationError(STALE_YEAR_MESSAGE);
}

/**
 * A save in the selected event. Travel fields write that event's participation, so they go with its
 * `eventId` (and the selection's own year, if it has one; never a substituted one). The API refuses
 * attendance history there (it is annual), and refuses a member who does not take part in the event
 * with a 400 the editor shows. So the annual parts go through `scope=profile`: attendance history
 * always, and the profile fields too when there is no travel change, so a non-participant can still
 * edit their profile. The event write goes first: a refusal then saves nothing.
 */
async function saveInEvent(
  domains: MemberDomains,
  memberId: string,
  scope: EventSelectionScope,
  patch: MemberSelfProfilePatch,
): Promise<void> {
  const { profile, campYear, yearsAttended } = patch;
  if (campYear !== undefined) {
    await domains.members.patchSelfProfile(memberId, {
      profile,
      campYear,
      eventId: scope.eventId,
      ...(scope.year === undefined ? {} : { year: scope.year }),
    });
  }
  const annual = {
    ...(campYear === undefined && profile !== undefined ? { profile } : {}),
    ...(yearsAttended === undefined ? {} : { yearsAttended }),
  };
  if (Object.keys(annual).length > 0) {
    await domains.members.patchSelfProfile(memberId, annual, { scope: "profile" });
  }
}
