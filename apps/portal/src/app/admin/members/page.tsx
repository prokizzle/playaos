import { Card, PageHeader } from "@playaos/ui-kit";

import { InviteUserForm } from "./add-member-form";
import { ExportMembersButton } from "./export-members-button";
import { getInviteBannerData, getUninvitedMembers, sendInviteBroadcast, sendInviteToMember } from "./import-actions";
import { ImportMembersModal } from "./import-modal";
import { InviteBanner } from "./invite-banner";
import { MembersTable } from "./members-table";

// Applicants and registered profiles are handled by /admin/accounts instead
const ROLES = ["super_admin", "admin", "member"] as const;
// Registered and pending profiles are handled by /admin/accounts — Needs Attention tab
const MEMBER_STATUSES = ["active", "inactive"] as const;

export default async function AdminMembersPage() {
  const inviteBanner = await getInviteBannerData();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        subtitle="Manage camp members and their roles"
        actions={
          <>
            <ExportMembersButton />
            <ImportMembersModal />
          </>
        }
      />

      {/* Invite Banner for imported members */}
      <InviteBanner
        count={inviteBanner.count}
        actions={{ getUninvitedMembers, sendInviteBroadcast, sendInviteToMember }}
        storageScope={inviteBanner.storageScope}
      />

      {/* Invite User Form */}
      <Card title="Add Member">
        <InviteUserForm />
      </Card>

      {/* Members Table (fully client-driven: fetches data via React Query) */}
      <Card noPadding>
        <MembersTable roles={[...ROLES]} statuses={[...MEMBER_STATUSES]} />
      </Card>
    </div>
  );
}
