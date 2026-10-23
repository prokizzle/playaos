import { redirect } from "next/navigation";

import { getMember, getReferrerById, updateProfile, uploadPhoto } from "@/app/(portal)/member/profile/actions";
import { getGravatarUrl } from "@/lib/gravatar";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { toEventDateRange } from "@/lib/queries/event-phases";

import { PhotoUpload } from "./photo-upload";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const member = await getMember();

  if (!member) {
    redirect("/login");
  }

  const gravatarUrl = getGravatarUrl(member.email, 192);

  // Get referrer info if set (cast to include new fields not yet in generated types)
  const memberWithExtras = member as typeof member & {
    referred_by_user_id?: string | null;
  };

  const { domains } = await requirePlayaosMember();
  const [referrer, phases] = await Promise.all([
    memberWithExtras.referred_by_user_id
      ? getReferrerById(memberWithExtras.referred_by_user_id)
      : Promise.resolve(null),
    domains.importantDates.getEventPhases(new Date().getFullYear()),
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
              currentPhotoUrl={member.profile_photo_path}
              gravatarUrl={gravatarUrl}
              name={member.name}
              actions={{ uploadPhoto }}
            />
          </div>
        </div>
      </div>

      <ProfileForm
        member={member}
        initialReferrer={referrer}
        gravatarUrl={gravatarUrl}
        eventDates={eventDates}
        onSave={updateProfile}
      />
    </div>
  );
}
