import Link from "next/link";
import { notFound } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Button } from "@playaos/ui-kit";
import { ArrowLeft } from "lucide-react";

import { getReferrerById } from "@/app/member/profile/actions";

import {
  getProfileById,
  getProfileEditHistory,
  updateAdminRoles,
  updateProfileFull,
  updateProfileRole,
  updateProfileStatus,
} from "../actions";
import { RoleBadge, StatusBadge } from "../member-status";
import { AdminMemberBikePanel } from "./admin-member-bike-panel";
import { AdminMemberPhotoUpload } from "./admin-member-photo-upload";
import { AdminMemberShelterPanel } from "./admin-member-shelter-panel";
import { AdminProfileEditor } from "./admin-profile-editor";
import { MemberAddOnsPanel } from "./member-add-ons-panel";
import { createAdminMemberPhotoUpload, saveAdminMemberPhoto } from "./photo-actions";
import { ProfileEditHistory } from "./profile-edit-history";
export default async function AdminMemberDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const profile = await getProfileById(id);

  if (!profile) {
    notFound();
  }

  const profileWithExtras = profile as typeof profile & {
    referredByUserId?: string | null;
  };

  const [referrer, editLogs, { orgId, role: actorRole }] = await Promise.all([
    profileWithExtras.referredByUserId ? getReferrerById(profileWithExtras.referredByUserId) : null,
    getProfileEditHistory(id),
    requireOrgContext(),
  ]);

  const role = (profile.role as string) || "applicant";
  const status = (profile.status as string) || "pending";

  return (
    <div className="mx-auto max-w-2xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 gap-2">
        <Link href="/admin/members">
          <ArrowLeft className="h-4 w-4" />
          Back to Members
        </Link>
      </Button>

      <div className="mb-8 flex items-center gap-4">
        <div>
          <h1 className="font-bold text-3xl">{profile.name}</h1>
          <p className="text-base-content/60">{profile.email ?? "No email on file"}</p>
          <div className="mt-2 flex gap-2">
            <RoleBadge role={role} />
            <StatusBadge status={status} />
          </div>
        </div>
      </div>

      {(actorRole === "admin" || actorRole === "super_admin") && (
        <div className="mb-8">
          <AdminMemberPhotoUpload
            memberId={profile.id}
            currentPhotoUrl={profile.profilePhotoPath}
            name={profile.name}
            actions={{
              createUpload: createAdminMemberPhotoUpload.bind(null, profile.id),
              savePhoto: saveAdminMemberPhoto.bind(null, profile.id),
            }}
          />
        </div>
      )}

      <AdminProfileEditor
        member={profile as unknown as Record<string, unknown>}
        referrer={referrer}
        actions={{ updateProfileRole, updateProfileStatus, updateAdminRoles, updateProfileFull }}
      />

      <MemberAddOnsPanel memberId={id} orgId={orgId} />

      <AdminMemberBikePanel memberId={id} orgId={orgId} />

      <AdminMemberShelterPanel memberId={id} orgId={orgId} />

      <ProfileEditHistory logs={editLogs} />
    </div>
  );
}
