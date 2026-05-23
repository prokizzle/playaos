import { SectionCard } from "@playa-os/portal-ui/ui/section-card";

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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-3xl">Members</h1>
          <p className="text-base-content/60">Manage camp members and their roles</p>
        </div>
        <div className="flex gap-2">
          <ExportMembersButton />
          <ImportMembersModal />
        </div>
      </div>

      {/* Invite Banner for imported members */}
      <InviteBanner
        count={inviteBanner.count}
        actions={{ getUninvitedMembers, sendInviteBroadcast, sendInviteToMember }}
        storageScope={inviteBanner.storageScope}
      />

      {/* Invite User Form */}
      <SectionCard title="Add Member">
        <InviteUserForm />
      </SectionCard>

      {/* Members Table (fully client-driven: fetches data via React Query) */}
      <SectionCard noPadding>
        <MembersTable roles={[...ROLES]} statuses={[...MEMBER_STATUSES]} />
      </SectionCard>
    </div>
  );
}
