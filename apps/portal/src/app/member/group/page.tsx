import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getLeadGroup, listGroupMembers } from "@playa-os/portal-data/queries/member-groups";
import { Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";

import { addGroupMemberAction } from "./actions";
import { AddGroupMemberForm } from "./add-group-member-form";

export const dynamic = "force-dynamic";

function statusLabel(status: string): string {
  if (status === "active") return "Active";
  if (status === "pending") return "Invite pending";
  return status;
}

export default async function MemberGroupPage() {
  const { orgId, profileId } = await requireOrgContext();

  const group = await getLeadGroup(profileId, orgId);
  if (!group) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-2xl">My group</h1>
          <p className="text-base-content/60">Households, RVs, and crews that join camp as a unit.</p>
        </div>
        <Card>
          <p className="text-base-content/60">
            You don't lead a member group in this camp. Ask a camp admin to set one up if your household or crew should
            join as a unit.
          </p>
        </Card>
      </div>
    );
  }

  const memberships = await listGroupMembers(group.id, orgId);
  const memberProfileIds = memberships.map((m) => m.profileId);
  // Org-scope the profile read too — never trust the membership row's denormalized org_id alone.
  const memberProfiles = memberProfileIds.length
    ? await dbAdmin.query.profiles.findMany({
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, memberProfileIds)),
        columns: { id: true, name: true, firstName: true, lastName: true, email: true, status: true },
      })
    : [];
  const profileById = new Map(memberProfiles.map((p) => [p.id, p]));

  const displayName = (id: string): string => {
    const p = profileById.get(id);
    if (!p) return "Unknown member";
    // `""` is not nullish, so `??` would never fall through to the email — check emptiness.
    const full = `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
    return p.name?.trim() || full || p.email;
  };

  /**
   * A freshly ingested member's MEMBERSHIP is `active` immediately, but their PROFILE is
   * `registered` until they claim the account — so membership status alone would show
   * "Active" for someone who has never signed in. Surface the invite state from the profile.
   */
  const rosterStatus = (membershipStatus: string, profileStatus: string | null | undefined): string => {
    if (membershipStatus !== "active") return statusLabel(membershipStatus);
    if (profileStatus === "registered" || profileStatus === "invite_sent") return "Invite pending";
    return "Active";
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">{group.name}</h1>
        <p className="text-base-content/60">
          You lead this group — add the rest of your crew here instead of each person onboarding separately.
        </p>
      </div>

      <Card title="Add a member">
        <AddGroupMemberForm action={addGroupMemberAction} />
      </Card>

      <Card title={`Group members (${memberships.length})`}>
        {memberships.length === 0 ? (
          <p className="text-base-content/60 text-sm">No one in the group yet — add your first member above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {memberships.map((m) => {
                  const p = profileById.get(m.profileId);
                  return (
                    <tr key={m.id}>
                      <td className="font-medium">{displayName(m.profileId)}</td>
                      <td className="text-sm">{p?.email ?? "—"}</td>
                      <td className="text-sm">{m.role}</td>
                      <td className="text-sm">{rosterStatus(m.status, p?.status)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
