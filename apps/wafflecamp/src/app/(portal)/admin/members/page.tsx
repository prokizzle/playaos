import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { isSuperAdmin } from "@/lib/auth/abilities";
import { isOk } from "@/lib/errors/result";
import { getCurrentMember } from "@/lib/playaos/current-member";

import {
  deleteProfile,
  inviteUser,
  updateAdminRoles,
  updateProfile,
  updateProfileRole,
  updateProfileStatus,
} from "./actions";
import { InviteUserForm } from "./add-member-form";
import {
  bulkCreateUsers,
  getUninvitedCount,
  getUninvitedMembers,
  sendInviteToMember,
  sendWelcomeEmails,
  validateImportEmails,
} from "./import-actions";
import { ImportMembersModal } from "./import-modal";
import { InviteBanner } from "./invite-banner";
import { MembersTable } from "./members-table";

const ROLES = ["admin", "member"] as const;
const STATUSES = ["active", "inactive"] as const;

export default async function AdminMembersPage() {
  const member = await getCurrentMember();
  const currentUserIsSuperAdmin = isSuperAdmin(member?.adminRoles ?? [], member?.isDeveloper === true);

  const uninvitedCountResult = await getUninvitedCount();
  const uninvitedCount = isOk(uninvitedCountResult) ? uninvitedCountResult.data : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        subtitle="Manage camp members and their roles"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/members/photos" className="btn btn-outline">
              Download Photos
            </Link>
            <ImportMembersModal actions={{ bulkCreateUsers, sendWelcomeEmails, validateImportEmails }} />
          </div>
        }
      />

      {/* Invite Banner for imported members */}
      <InviteBanner
        initialCount={uninvitedCount}
        actions={{ getUninvitedCount, getUninvitedMembers, sendInviteToMember }}
      />

      {/* Invite User Form */}
      <InviteUserForm actions={{ inviteUser }} />

      {/* Members Table (fully client-driven: fetches data via React Query) */}
      <MembersTable
        roles={[...ROLES]}
        statuses={[...STATUSES]}
        currentUserIsSuperAdmin={currentUserIsSuperAdmin}
        actions={{
          updateProfileRole,
          updateProfileStatus,
          updateAdminRoles,
          updateProfile,
          deleteProfile,
          sendInviteToMember,
        }}
      />
    </div>
  );
}
