import { PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { changeAdminRoleAction, inviteAdminAction, removeAdminAction } from "./actions";
import { listOrgAdmins, listPendingInvites } from "./data";
import { OrgAdminsManager } from "./org-admins-manager";

export const dynamic = "force-dynamic";

interface OrgAdminsPageProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgAdminsPage({ params }: OrgAdminsPageProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);

  if (!org) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Admins" className="mb-4" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const [admins, pendingInvites] = await Promise.all([listOrgAdmins(orgId), listPendingInvites(orgId)]);

  return (
    <OrgAdminsManager
      orgId={orgId}
      admins={admins}
      pendingInvites={pendingInvites}
      actions={{
        invite: inviteAdminAction,
        changeRole: changeAdminRoleAction,
        remove: removeAdminAction,
      }}
    />
  );
}
