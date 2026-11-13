import { redirect } from "next/navigation";

import type { MemberProfileDetails } from "@playaos/api-client";
import type { ProfileEventDateRange, ProfileTravelWindow } from "@playaos/ui-kit/profile";

import {
  getMember,
  getReferrerById,
  loadOriginalPhoto,
  updateProfile,
  uploadPhoto,
} from "@/app/(portal)/member/profile/actions";
import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { getGravatarUrl } from "@/lib/gravatar";
import { fromApiSelfProfile } from "@/lib/playaos/domains/self-profile";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";
import { resolveBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope, serverYearForScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { toEventDateRange } from "@/lib/queries/event-phases";

import { PhotoUpload } from "./photo-upload";
import { ProfileForm } from "./profile-form";
import { SelfProfileForm } from "./self-profile-form";

type Domains = Awaited<ReturnType<typeof requirePlayaosMember>>["domains"];

interface CanonicalRead {
  year: number;
  details: MemberProfileDetails;
}

/**
 * The canonical profile in the shell's selected event (playa-0i3qp.11.140). Without a selection,
 * exactly main's reads: the active camp year, then the profile for it. A selected event's year is
 * the member bootstrap's for the whole scope; the profile is read by event.
 */
async function readCanonicalProfile(domains: Domains, scope: EventSelectionScope | undefined): Promise<CanonicalRead> {
  if (!scope) {
    const year = await domains.members.getSelfProfileYear();
    return { year, details: await domains.members.getSelfProfileDetails(year) };
  }
  // The year is the server's for the whole scope, as the save guard reads it (#2522 review, r4563980171).
  const [details, year] = await Promise.all([
    domains.members.getSelfProfileDetails(scope.year, scope.eventId),
    serverYearForScope(domains, scope),
  ]);
  return { year, details };
}

/**
 * The travel dates the editor offers (#2522 review, r4563613377). The annual scope, and an event with
 * a `burn_week` row, keep burn week's phases. An event without one bounds travel by its own start and
 * end dates, and an event with no dates still edits travel, unbounded: the controls never hide in
 * event mode. Only the annual scope without burn week shows "dates not announced", as on main.
 */
async function readTravelDates(
  domains: Domains,
  scope: EventSelectionScope | undefined,
  year: number,
): Promise<ProfileEventDateRange | ProfileTravelWindow | null> {
  const phases = await domains.importantDates.getEventPhases(scope ?? year);
  if (phases) return toEventDateRange(phases);
  if (!scope) return null;
  const event = (await domains.memberPortal.listPublishedEvents()).find((row) => row.id === scope.eventId);
  return event?.startDate && event.endDate ? { rangeStart: event.startDate, rangeEnd: event.endDate } : {};
}

export default async function ProfilePage() {
  const { domains } = await requirePlayaosMember();
  let year: number;
  let scope: EventSelectionScope | undefined;
  let canonicalProfile: MemberProfileDetails | null = null;
  if (resolveBackend("members") === "playaos") {
    const loaded = await loadInSelectedScope(domains, (selected) => readCanonicalProfile(domains, selected));
    if (loaded.kind === "pick") return <ScopeReloadNotice />;
    ({ year, details: canonicalProfile } = loaded.value);
    scope = loaded.scope;
  } else {
    year = await domains.members.getSelfProfileYear();
  }
  const member = canonicalProfile ? fromApiSelfProfile(canonicalProfile) : await getMember();

  if (!member) {
    redirect("/login");
  }

  const gravatarUrl = getGravatarUrl(member.email, 192);

  // Get referrer info if set (cast to include new fields not yet in generated types)
  const memberWithExtras = member as typeof member & {
    referred_by_user_id?: string | null;
  };

  const [referrer, travelDates, legacyDates] = await Promise.all([
    memberWithExtras.referred_by_user_id
      ? getReferrerById(memberWithExtras.referred_by_user_id)
      : Promise.resolve(null),
    canonicalProfile ? readTravelDates(domains, scope, year) : null,
    // The legacy form reads burn week for the configured year only, as before.
    canonicalProfile
      ? null
      : domains.importantDates.getEventPhases(year).then((phases) => (phases ? toEventDateRange(phases) : null)),
  ]);

  // A selected event the member does not take part in: the API reads no travel state for it and
  // refuses travel saves. Say so up front rather than only when a save fails.
  const notInEvent = scope !== undefined && canonicalProfile?.campYear === null;

  return (
    <ShellScopeMatch scope={scope}>
      <div className="container max-w-2xl py-8">
        <h1 className="mb-8 font-bold text-3xl">Edit Profile</h1>
        {notInEvent && (
          <div role="status" className="alert alert-info mb-8">
            <span>
              You are not taking part in this event, so its travel details cannot be saved. Your profile and attendance
              history still save.
            </span>
          </div>
        )}

        <div className="card mb-8 bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Profile Photo</h2>
            <div className="flex justify-center">
              <PhotoUpload
                subjectKey={member.id}
                currentPhotoUrl={member.profile_photo_path}
                gravatarUrl={gravatarUrl}
                name={member.name}
                actions={{ uploadPhoto, loadOriginalPhoto }}
              />
            </div>
          </div>
        </div>

        {canonicalProfile ? (
          <SelfProfileForm
            initialProfile={canonicalProfile}
            year={year}
            scope={scope}
            initialReferrer={referrer}
            gravatarUrl={gravatarUrl}
            eventDates={travelDates}
          />
        ) : (
          <ProfileForm
            member={member}
            initialReferrer={referrer}
            gravatarUrl={gravatarUrl}
            eventDates={legacyDates}
            onSave={updateProfile}
          />
        )}
      </div>
    </ShellScopeMatch>
  );
}
