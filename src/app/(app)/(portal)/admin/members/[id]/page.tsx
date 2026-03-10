import Link from "next/link";
import { notFound } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { getReferrerById } from "@/app/(app)/(portal)/member/profile/actions";

import { getProfileById, getProfileEditHistory } from "../actions";
import { AdminProfileEditor } from "./admin-profile-editor";
import { ProfileEditHistory } from "./profile-edit-history";

const roleColors: Record<string, string> = {
  super_admin: "badge-error",
  admin: "badge-error",
  member: "badge-primary",
  applicant: "badge-secondary",
};

const statusColors: Record<string, string> = {
  active: "badge-success",
  approved: "badge-success",
  pending: "badge-warning",
  registered: "badge-ghost",
  rejected: "badge-error",
  inactive: "badge-ghost",
};

export default async function AdminMemberDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const profile = await getProfileById(id);

  if (!profile) {
    notFound();
  }

  const profileWithExtras = profile as typeof profile & {
    referred_by_user_id?: string | null;
  };

  const [referrer, editLogs] = await Promise.all([
    profileWithExtras.referred_by_user_id ? getReferrerById(profileWithExtras.referred_by_user_id) : null,
    getProfileEditHistory(id),
  ]);

  const role = (profile.role as string) || "applicant";
  const status = (profile.status as string) || "pending";

  return (
    <div className="container max-w-2xl py-8">
      <Link href="/admin/members" className="btn btn-ghost btn-sm mb-4 gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Members
      </Link>

      <div className="mb-8 flex items-center gap-4">
        <div>
          <h1 className="font-bold text-3xl">{profile.name}</h1>
          <p className="text-base-content/60">{profile.email}</p>
          <div className="mt-2 flex gap-2">
            <span className={`badge ${roleColors[role] || "badge-ghost"}`}>{role.replace("_", " ")}</span>
            <span className={`badge ${statusColors[status] || "badge-ghost"}`}>{status}</span>
          </div>
        </div>
      </div>

      <AdminProfileEditor member={profile as Record<string, unknown>} referrer={referrer} />

      <ProfileEditHistory logs={editLogs} />
    </div>
  );
}
