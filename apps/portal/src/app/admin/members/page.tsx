import { requireAdminContext } from "@playa-os/portal-auth/context";
import { PROFILE_ROLES } from "@playa-os/portal-data/contracts/profile-role";
import { PROFILE_STATUS } from "@playa-os/portal-data/contracts/profile-status";
import { PageHeader } from "@playaos/ui-kit";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { AddMemberModal } from "./add-member-modal";
import { ImportMembersModal } from "./import-modal";
import { MembersTable } from "./members-table";

const MEMBER_STATUSES = [PROFILE_STATUS.active, PROFILE_STATUS.inactive] as const;

export default async function AdminMembersPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  // An invite records attendance only on the annual path (ADR-132, playa-0i3qp.11.2.20).
  const annualScopeToken = scope.kind === "annual" ? eventScopeToken(scope) : null;
  const scopeToken = scope.kind === "event" || scope.kind === "annual" ? eventScopeToken(scope) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        subtitle="Manage camp members and their roles"
        actions={
          <div className="flex gap-2">
            <ImportMembersModal />
            {/* Keyed by the rendered scope: a draft invite never carries over to another scope. */}
            <AddMemberModal key={scopeToken ?? "unresolved"} annualScopeToken={annualScopeToken} />
          </div>
        }
      />
      {/* A scope that needs an event choice or a configured year would only fetch a 409/400 and show
          "No results."; say what to do instead (#2352 review). */}
      {scope.kind === "event" || scope.kind === "annual" ? (
        <MembersTable
          key={scopeToken ?? "unresolved"}
          roles={[...PROFILE_ROLES]}
          statuses={[...MEMBER_STATUSES]}
          scopeToken={scopeToken}
        />
      ) : (
        <AdminScopeUnavailable scope={scope} action="/admin/members" feature="the member list" />
      )}
    </div>
  );
}
