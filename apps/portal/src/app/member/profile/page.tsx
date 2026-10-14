import { redirect } from "next/navigation";

import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Card, PageHeader } from "@playaos/ui-kit";

import { getGravatarUrl } from "@/lib/gravatar";

import { getMember, getReferrerById } from "./actions";
import { PhotoUpload } from "./photo-upload";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const { orgId } = await requireOrgContext();
  const [member, activeYear] = await Promise.all([getMember(), getActiveYear(orgId)]);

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

  const teamNames = await getAdminTeamNamesByProfile(orgId, activeYear?.year ?? new Date().getFullYear(), [member.id]);

  return (
    <div className="container max-w-2xl py-8">
      <PageHeader title="Edit Profile" className="mb-8" />

      <Card title="Profile Photo" className="mb-8">
        <div className="flex justify-center">
          <PhotoUpload
            hasOriginalPhoto={Boolean(member.profilePhotoOriginalPath)}
            currentPhotoUrl={member.profilePhotoPath}
            gravatarUrl={gravatarUrl}
            name={member.name}
          />
        </div>
      </Card>

      <ProfileForm
        member={member}
        initialReferrer={referrer}
        gravatarUrl={gravatarUrl}
        year={activeYear?.year}
        adminTeamLabel={formatAdminTeamLabel(teamNames.get(member.id))}
      />
    </div>
  );
}
