import { PROFILE_ROLES } from "@playa-os/portal-data/contracts/profile-role";
import { PROFILE_STATUS } from "@playa-os/portal-data/contracts/profile-status";
import { PageHeader } from "@playaos/ui-kit";

import { AddMemberModal } from "./add-member-modal";
import { ImportMembersModal } from "./import-modal";
import { MembersTable } from "./members-table";

const MEMBER_STATUSES = [PROFILE_STATUS.active, PROFILE_STATUS.inactive] as const;

export default async function AdminMembersPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        subtitle="Manage camp members and their roles"
        actions={
          <div className="flex gap-2">
            <ImportMembersModal />
            <AddMemberModal />
          </div>
        }
      />
      <MembersTable roles={[...PROFILE_ROLES]} statuses={[...MEMBER_STATUSES]} />
    </div>
  );
}
