"use client";

import { useRouter } from "next/navigation";

import type { MemberProfileDetails } from "@playaos/api-client";
import { MemberProfileEditor, type ProfileEventDateRange, type ProfileTravelWindow } from "@playaos/ui-kit/profile";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";
import { logError } from "@/lib/errors/logger";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";

import { searchMembers } from "./actions";
import { deriveDirectoryDisplayName } from "./components/profile-form.selectors";
import { loadMemberProfile, saveMemberProfile } from "./profile-editor-actions";
import { dietaryOptions, teamOptions } from "./profile-form.constants";
import type { ProfileReferrer } from "./types/profile-referrer";

interface SelfProfileFormProps {
  initialProfile: MemberProfileDetails;
  year: number;
  /** The scope the page rendered for; every load and save is bound to it (playa-0i3qp.11.140). */
  scope: EventSelectionScope | undefined;
  initialReferrer: ProfileReferrer | null;
  gravatarUrl: string | null;
  /** Burn week's phases, an event's own window, or null for the annual scope without burn week. */
  eventDates: ProfileEventDateRange | ProfileTravelWindow | null;
}

export function SelfProfileForm({
  initialProfile,
  year,
  scope,
  initialReferrer,
  gravatarUrl,
  eventDates,
}: SelfProfileFormProps) {
  const router = useRouter();
  return (
    <MemberProfileEditor
      initialProfile={initialProfile}
      year={year}
      loadProfile={async () => {
        const result = await loadMemberProfile(scope);
        if (!result.success) throw new Error(result.error);
        return result.data;
      }}
      saveProfile={async (patch) => {
        const result = await saveMemberProfile(scope, year, patch);
        if (!result.success) throw new Error(result.error);
      }}
      onRefresh={() => router.refresh()}
      onError={(error) => logError(error, { action: "MemberProfileEditor" })}
      eventDates={eventDates}
      campName="Waffles & House"
      options={{ dietary: dietaryOptions, teams: teamOptions, shirtSizes: ["XS", "S", "M", "L", "XL", "2XL", "3XL"] }}
      referrers={{
        initial: initialReferrer ? { id: initialReferrer.id, name: initialReferrer.displayName } : null,
        search: async (query) =>
          (await searchMembers(query)).map((member) => ({ id: member.id, name: member.displayName })),
      }}
      renderDirectoryPreview={({ draft, profile }) => {
        const person = { ...profile.profile, ...draft.profile };
        const travel = { ...profile.campYear, ...draft.campYear };
        const social = person.socialMedia;
        return (
          <DirectoryProfileCard
            name={deriveDirectoryDisplayName(
              person.firstName ?? "",
              person.lastName ?? "",
              person.directoryNameDisplay ?? "name",
              person.playaName,
            )}
            profilePhotoPath={person.profilePhotoPath}
            gravatarUrl={gravatarUrl}
            bio={person.bio}
            homeCity={person.homeCity}
            teamName={null}
            role={person.role}
            is747Alumni={person.is747Alumni}
            isAttendingThisYear={travel.attendanceResponse === "attending"}
            attendanceYear={year}
            yearJoined={person.yearJoined}
            yearsAttended={draft.yearsAttended ?? profile.yearsAttended}
            arrivalDate={travel.arrivalDate ?? null}
            departureDate={travel.departureDate ?? null}
            socialMedia={
              social
                ? {
                    instagram: social.instagram ?? undefined,
                    twitter: social.twitter ?? undefined,
                    tiktok: social.tiktok ?? undefined,
                    facebook: social.facebook ?? undefined,
                  }
                : null
            }
            showSocialsInDirectory={person.showSocialsInDirectory}
            isPreview
          />
        );
      }}
    />
  );
}
