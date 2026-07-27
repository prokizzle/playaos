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

/** The group a profile leads in this org, or `null`. */
export async function getLeadGroup(leaderProfileId: string, orgId: string) {
  const group = await dbAdmin.query.memberGroups.findFirst({
    where: and(eq(memberGroups.leaderProfileId, leaderProfileId), eq(memberGroups.orgId, orgId)),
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
