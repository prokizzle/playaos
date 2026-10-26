import { redirect } from "next/navigation";

import {
  getMember,
  getReferrerById,
  loadOriginalPhoto,
  updateProfile,
  uploadPhoto,
} from "@/app/(portal)/member/profile/actions";
import { getGravatarUrl } from "@/lib/gravatar";
import { fromApiSelfProfile } from "@/lib/playaos/domains/self-profile";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { toEventDateRange } from "@/lib/queries/event-phases";

import { PhotoUpload } from "./photo-upload";
import { ProfileForm } from "./profile-form";
import { SelfProfileForm } from "./self-profile-form";

export default async function ProfilePage() {
  const { domains } = await requirePlayaosMember();
  const year = await domains.members.getSelfProfileYear();
  const canonicalProfile =
    resolveBackend("members") === "playaos" ? await domains.members.getSelfProfileDetails(year) : null;
  const member = canonicalProfile ? fromApiSelfProfile(canonicalProfile) : await getMember();

  if (!member) {
    redirect("/login");
  }

  const gravatarUrl = getGravatarUrl(member.email, 192);

  // Get referrer info if set (cast to include new fields not yet in generated types)
  const memberWithExtras = member as typeof member & {
    referred_by_user_id?: string | null;
  };

  const [referrer, phases] = await Promise.all([
    memberWithExtras.referred_by_user_id
      ? getReferrerById(memberWithExtras.referred_by_user_id)
      : Promise.resolve(null),
    domains.importantDates.getEventPhases(year),
  ]);

  const eventDates = phases ? toEventDateRange(phases) : null;

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="mb-8 font-bold text-3xl">Edit Profile</h1>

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
          initialReferrer={referrer}
          gravatarUrl={gravatarUrl}
          eventDates={eventDates}
        />
      ) : (
        <ProfileForm
          member={member}
          initialReferrer={referrer}
          gravatarUrl={gravatarUrl}
          eventDates={eventDates}
          onSave={updateProfile}
        />
      )}
    </div>
  );
}
