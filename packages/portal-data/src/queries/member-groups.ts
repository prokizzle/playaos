import { dbAdmin } from "@playa-os/db/client";
import { memberGroupMembers, memberGroups } from "@playa-os/db/schema";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

/**
 * Camp member groups + group leaders — foundation (PLA-969).
 *
 * A member group is a durable set of members (household / RV / crew) with a
 * designated leader. Leadership is RELATIONAL, not a CASL role: the leader keeps
 * their base `member` role, and every on-behalf write (ingest, profile edit,
 * shift signup — Slices 2–4) is gated by {@link assertLeadsGroupContaining}.
 * All reads/writes here are org-scoped and go through `dbAdmin` (RLS-bypassing,
 * ADR-013); RLS on the tables is the SELECT defense-in-depth for the auth path.
 */

export interface CreateGroupInput {
  orgId: string;
  leaderProfileId: string;
  name?: string;
}

/**
 * Create a group and enroll its leader as an active member atomically. The
 * leader is also a group member (role `leader`, status `active`) so they appear
 * in the roster and {@link assertLeadsGroupContaining} covers self-management.
 */
export async function createGroup(input: CreateGroupInput): Promise<{ id: string }> {
  const { orgId, leaderProfileId, name } = input;
  return dbAdmin.transaction(async (tx) => {
    const [group] = await tx
      .insert(memberGroups)
      .values({ orgId, name, leaderProfileId })
      .returning({ id: memberGroups.id });
    await tx.insert(memberGroupMembers).values({
      orgId,
      groupId: group.id,
      profileId: leaderProfileId,
      role: "leader",
      status: "active",
    });
    return group;
  });
}

/**
 * The group id a profile ACTIVELY LEADS in this org, or `null`. Resolved from an
 * active `role='leader'` membership row — the authoritative, relational source —
 * NOT the denormalized `member_groups.leader_profile_id` pointer, which could be
 * stale (leader membership removed/declined) and would otherwise grant on-behalf
 * access to a non-leader. The partial-unique "one active membership per member
 * per org" makes this unambiguous.
 */
async function resolveLedGroupId(leaderProfileId: string, orgId: string): Promise<string | null> {
  const row = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { groupId: true },
    where: and(
      eq(memberGroupMembers.profileId, leaderProfileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.role, "leader"),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  return row?.groupId ?? null;
}

/** The group a profile actively leads in this org, or `null` (relational — see {@link resolveLedGroupId}). */
export async function getLeadGroup(leaderProfileId: string, orgId: string) {
  const groupId = await resolveLedGroupId(leaderProfileId, orgId);
  if (!groupId) return null;
  const group = await dbAdmin.query.memberGroups.findFirst({
    where: and(eq(memberGroups.id, groupId), eq(memberGroups.orgId, orgId)),
  });
  return group ?? null;
}

/** All membership rows for a group (org-scoped). */
export async function listGroupMembers(groupId: string, orgId: string) {
  return dbAdmin.query.memberGroupMembers.findMany({
    where: and(eq(memberGroupMembers.groupId, groupId), eq(memberGroupMembers.orgId, orgId)),
  });
}

/**
 * The single authorization gate for every leader on-behalf action. Resolves the
 * group the actor leads and verifies the target is an ACTIVE member of it, all
 * scoped to `orgId`. Returns the shared `groupId` on success; throws
 * {@link ForbiddenError} otherwise (no led group, target in another/no group,
 * cross-org). Admin/super_admin overrides are handled by their existing CASL
 * abilities at the call site — this guard is strictly the leader relationship.
 */
export async function assertLeadsGroupContaining(
  leaderProfileId: string,
  targetProfileId: string,
  orgId: string,
): Promise<string> {
  // Resolve via getLeadGroup, which loads member_groups by (id, orgId) — so the
  // returned group is verified to belong to `orgId`. This matters because
  // member_group_members.group_id is FK'd to member_groups.id only (not the
  // composite (org_id, id)); trusting the membership row's denormalized org_id
  // alone could otherwise return a group outside the requested org.
  const group = await getLeadGroup(leaderProfileId, orgId);
  if (!group) {
    throw new ForbiddenError("You don't lead a member group in this camp.");
  }
  const membership = await dbAdmin.query.memberGroupMembers.findFirst({
    where: and(
      eq(memberGroupMembers.groupId, group.id),
      eq(memberGroupMembers.profileId, targetProfileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  if (!membership) {
    throw new ForbiddenError("That member isn't in a group you lead.");
  }
  return group.id;
}
