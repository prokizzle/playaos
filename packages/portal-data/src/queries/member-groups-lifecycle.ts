import { dbAdmin } from "@playa-os/db/client";
import { memberGroupMembers } from "@playa-os/db/schema";
import { ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq, ne } from "drizzle-orm";

import { assertLeadsGroupContaining, getLeadGroup } from "./member-groups";

/**
 * Group membership lifecycle — leave, remove, decline (PLA-976).
 *
 * Membership was previously one-way: once a leader added you, you were in the group
 * permanently and they could edit your logistics and act on your behalf indefinitely.
 * `declined` existed only as a CHECK-constraint literal — nothing ever wrote it.
 *
 * Two exits, differing only in who acts:
 *
 *   leaveGroup             — the member opts out of leader management
 *   removeMemberFromGroup  — the leader removes someone from their group
 *
 * Both set `status: "declined"` rather than deleting the row, so the history of who was
 * invited by whom survives and `declined` stays distinguishable from "never added".
 *
 * Neither is reversible by the leader: `member-groups-ingest` refuses to re-add a
 * profile with a declined row for that group, because the upsert would otherwise flip it
 * back to `active` and silently undo the exit. Rejoining is the member's own action.
 *
 * NOTE: the schema does not record WHO ended the membership, so the two exits are
 * indistinguishable afterwards. That is why the ingest refusal is worded neutrally
 * rather than claiming the member left.
 *
 * Revocation is immediate by construction: `assertLeadsGroupContaining` matches only
 * `status='active'` rows, so the moment a membership stops being active the leader's
 * on-behalf authority over that member ends — no separate cleanup step.
 */

/** A member leaves the group they belong to. Their profile and camp membership are untouched. */
export async function leaveGroup(profileId: string, orgId: string): Promise<{ groupId: string }> {
  const membership = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { id: true, groupId: true, role: true },
    where: and(
      eq(memberGroupMembers.profileId, profileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  if (!membership) throw new NotFoundError("Group membership");

  // A leader leaving would orphan the group — every remaining member would lose their
  // point of contact, and `getLeadGroup` would return null for a group that still has
  // members. Leadership must be transferred by an admin first (PLA-974).
  if (membership.role === "leader") {
    throw new ForbiddenError("Transfer leadership before leaving the group — ask a camp admin.");
  }

  await dbAdmin
    .update(memberGroupMembers)
    .set({ status: "declined", updatedAt: new Date().toISOString() })
    .where(and(eq(memberGroupMembers.id, membership.id), eq(memberGroupMembers.orgId, orgId)));

  return { groupId: membership.groupId };
}

/**
 * A leader removes a member from the group they lead.
 *
 * Authorization is the same relational gate every other on-behalf action uses, so a
 * leader can only remove people already in their own group.
 */
export async function removeMemberFromGroup(
  leaderProfileId: string,
  targetProfileId: string,
  orgId: string,
): Promise<{ groupId: string }> {
  if (leaderProfileId === targetProfileId) {
    throw new ForbiddenError("Transfer leadership before leaving the group — ask a camp admin.");
  }

  const groupId = await assertLeadsGroupContaining(leaderProfileId, targetProfileId, orgId);

  await dbAdmin
    .update(memberGroupMembers)
    .set({ status: "declined", updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(memberGroupMembers.groupId, groupId),
        eq(memberGroupMembers.profileId, targetProfileId),
        eq(memberGroupMembers.orgId, orgId),
        // Never touch the leader's own row, even if ids were somehow confused upstream.
        ne(memberGroupMembers.role, "leader"),
      ),
    );

  return { groupId };
}

/** The group a member belongs to as a NON-leader, or `null`. Drives the member-facing
 *  "who leads me" view and the leave control. */
export async function getMemberGroupMembership(profileId: string, orgId: string) {
  const membership = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { id: true, groupId: true, role: true, status: true, invitedBy: true },
    where: and(
      eq(memberGroupMembers.profileId, profileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  if (!membership || membership.role === "leader") return null;
  return membership;
}

/** Whether this profile has previously declined membership of this specific group.
 *  Ingest consults this so a re-add cannot silently reinstate a decline. */
export async function hasDeclinedGroup(profileId: string, groupId: string, orgId: string): Promise<boolean> {
  const row = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { id: true },
    where: and(
      eq(memberGroupMembers.groupId, groupId),
      eq(memberGroupMembers.profileId, profileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "declined"),
    ),
  });
  return Boolean(row);
}

export { getLeadGroup };
