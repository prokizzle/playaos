import { redirect } from "next/navigation";

import { adminTeamScopeOf, formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Card, PageHeader } from "@playaos/ui-kit";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { getGravatarUrl } from "@/lib/gravatar";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { getMember, getReferrerById } from "./actions";
import { loadProfileForScope } from "./load-profile";
import { PhotoUpload } from "./photo-upload";
import { ProfileForm } from "./profile-form";

interface PhotoCardMember {
  email: string | null;
  name: string | null;
  profilePhotoPath: string | null;
  profilePhotoOriginalPath: string | null;
}

function ProfilePhotoCard({ member, gravatarUrl }: { member: PhotoCardMember; gravatarUrl: string | null }) {
  return (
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
  );
}

export default async function ProfilePage() {
  const { orgId, profileId, role } = await requireOrgContext();
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);

  // ADR-132: with no scope to render (several events this year, or no camp year), the member keeps
  // the header and the photo card; the form, whose travel and attendance are per scope, is replaced
  // by the fallback. An unknown ?eventId= 404s inside MemberScopeUnavailable.
  if (scope.kind !== "event" && scope.kind !== "annual") {
    const profile = await getMember();
    if (!profile) redirect("/login");
    return (
      <div className="container max-w-2xl py-8">
        <PageHeader title="Edit Profile" className="mb-8" />
        <ProfilePhotoCard member={profile} gravatarUrl={getGravatarUrl(profile.email, 192)} />
        <MemberScopeUnavailable scope={scope} action="/member/profile" />
      </div>
    );
  }

  const token = eventScopeToken(scope);
  const member = await loadProfileForScope({ orgId, profileId }, scope);

  if (!member) {
    redirect("/login");
  }

  const gravatarUrl = getGravatarUrl(member.email, 192);

  // Get referrer info if set (cast to include new fields not yet in generated types)
  const memberWithExtras = member as typeof member & {
    referred_by_user_id?: string | null;
    role?: string;
  };
  const [referrer, teamNames] = await Promise.all([
    memberWithExtras.referred_by_user_id ? getReferrerById(memberWithExtras.referred_by_user_id) : null,
    getAdminTeamNamesByProfile(orgId, adminTeamScopeOf(scope), [member.id]),
  ]);

  // Keyed by scope: switching events remounts the form, so event A's dirty values never reach event B.
  return (
    <div key={token} className="container max-w-2xl py-8">
      <PageHeader title="Edit Profile" className="mb-8" />

      <ProfilePhotoCard member={member} gravatarUrl={gravatarUrl} />

      <ProfileForm
        member={member}
        scopeToken={token}
        initialReferrer={referrer}
        gravatarUrl={gravatarUrl}
        year={scope.year}
        eventName={scope.kind === "event" ? scope.event.name : undefined}
        campLogisticsEnabled={member.camp_logistics_enabled ?? true}
        adminTeamLabel={formatAdminTeamLabel(teamNames.get(member.id))}
      />
    </div>
  );
}
