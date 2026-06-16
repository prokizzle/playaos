import { PageHeader } from "@playaos/ui-kit";

import { AddMemberModal } from "./add-member-modal";
import { ImportMembersModal } from "./import-modal";
import { MembersTable } from "./members-table";

const ROLES = ["super_admin", "admin", "member"] as const;
const MEMBER_STATUSES = ["active", "inactive"] as const;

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
      <MembersTable roles={[...ROLES]} statuses={[...MEMBER_STATUSES]} />
    </div>
  );
}
