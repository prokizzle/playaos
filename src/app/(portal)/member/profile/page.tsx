import { redirect } from "next/navigation";

import { getGravatarUrl } from "@/lib/gravatar";

import { getMember, getReferrerById } from "./actions";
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
    role?: string;
  };
  const referrer = memberWithExtras.referred_by_user_id
    ? await getReferrerById(memberWithExtras.referred_by_user_id)
    : null;

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="mb-8 font-bold text-3xl">Edit Profile</h1>

      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Profile Photo</h2>
          <div className="flex justify-center">
            <PhotoUpload currentPhotoUrl={member.profile_photo_path} gravatarUrl={gravatarUrl} name={member.name} />
          </div>
        </div>
      </div>

      <ProfileForm member={member} initialReferrer={referrer} gravatarUrl={gravatarUrl} />
    </div>
  );
}
