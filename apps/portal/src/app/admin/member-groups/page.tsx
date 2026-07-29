import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listAllGroupRosters, listGroups } from "@playa-os/portal-data/queries/member-groups-admin";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq, inArray } from "drizzle-orm";

import { createMemberGroupAction, renameMemberGroupAction, transferMemberGroupLeadershipAction } from "./actions";
import { MemberGroupsManager } from "./member-groups-manager";

export const dynamic = "force-dynamic";

/** Members eligible to lead a NEW group. A profile can hold only one active
 *  membership per org, so anyone already in a group is excluded — offering them
 *  would just produce a conflict error on submit. */
async function listEligibleLeaders(orgId: string, takenProfileIds: Set<string>) {
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      email: profiles.email,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, ["active", "approved", "registered"])))
    .orderBy(asc(profiles.lastName), asc(profiles.firstName));

  return rows
    .filter((r) => !takenProfileIds.has(r.id))
    .map((r) => ({
      id: r.id,
      // `""` is not nullish — `??` would not fall through to the email.
      label: r.name?.trim() || `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || r.email,
      email: r.email,
    }));
}

export default async function AdminMemberGroupsPage() {
  const { orgId } = await requireAdminContext();

  const groups = await listGroups(orgId);

  // One roster query for every group, not one per group — a per-group query is an
  // N+1 that grows with the camp.
  const rosterRows = await listAllGroupRosters(orgId);
  const rosterByGroup = new Map<string, typeof rosterRows>();
  for (const row of rosterRows) {
    const bucket = rosterByGroup.get(row.groupId);
    if (bucket) bucket.push(row);
    else rosterByGroup.set(row.groupId, [row]);
  }

  const takenProfileIds = new Set(rosterRows.filter((m) => m.status === "active").map((m) => m.profileId));
  const eligibleLeaders = await listEligibleLeaders(orgId, takenProfileIds);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Member groups"
        subtitle="Households, RVs, and crews that join camp as a unit. A group leader can add their people and manage their details."
      />
      <MemberGroupsManager
        groups={groups.map((g) => ({
          ...g,
          members: (rosterByGroup.get(g.id) ?? []).map((m) => ({
            profileId: m.profileId,
            role: m.role,
            status: m.status,
            label: m.name?.trim() || `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || m.email,
            email: m.email,
          })),
        }))}
        eligibleLeaders={eligibleLeaders}
        actions={{
          createGroup: createMemberGroupAction,
          renameGroup: renameMemberGroupAction,
          transferLeadership: transferMemberGroupLeadershipAction,
        }}
      />
    </div>
  );
}
