import { dbAdmin } from "@playa-os/db/client";
import { memberGroupMembers, memberGroups, profiles } from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, count, eq, ne } from "drizzle-orm";

/**
 * Admin management of member groups (PLA-974).
 *
 * Slices 1–3 built the leader capabilities but nothing that CREATES a group or
 * designates a leader, so the whole feature was unreachable — `createGroup` had
 * zero callers outside its own test. This module is the admin surface that makes
 * it reachable.
 *
 * Leadership is RELATIONAL (see `member-groups.ts`): the authoritative fact is an
 * active `member_group_members` row with `role='leader'`. The
 * `member_groups.leader_profile_id` pointer is denormalized display metadata and
 * is kept in sync here, but is never what authorization reads.
 */

/** A profile is an ACTIVE member of at most one group per org — enforced by the
 *  partial unique index `member_group_members_one_active_per_member`. Both group
 *  creation and leadership transfer have to respect that. */
const ALREADY_IN_A_GROUP = "That member is already in another group. Remove them from it first.";

export interface GroupSummary {
  id: string;
  name: string | null;
  leaderProfileId: string | null;
  leaderName: string | null;
  leaderEmail: string | null;
  memberCount: number;
  createdAt: string | null;
}

/**
 * Every group in the org with its leader and active-member count.
 *
 * The leader is resolved through the active `role='leader'` membership row — the
 * same relational source authorization uses — so a group whose leader membership
 * was removed correctly shows as leaderless here rather than displaying a stale
 * pointer.
 */
export async function listGroups(orgId: string): Promise<GroupSummary[]> {
  const rows = await dbAdmin
    .select({
      id: memberGroups.id,
      name: memberGroups.name,
      createdAt: memberGroups.createdAt,
      leaderProfileId: memberGroupMembers.profileId,
      leaderName: profiles.name,
      leaderFirstName: profiles.firstName,
      leaderLastName: profiles.lastName,
      leaderEmail: profiles.email,
    })
    .from(memberGroups)
    // Org-scope the JOIN, not just the WHERE — a membership row is FK'd to
    // member_groups.id only, so an unscoped join could surface another tenant's row.
    .leftJoin(
      memberGroupMembers,
      and(
        eq(memberGroupMembers.groupId, memberGroups.id),
        eq(memberGroupMembers.orgId, orgId),
        eq(memberGroupMembers.role, "leader"),
        eq(memberGroupMembers.status, "active"),
      ),
    )
    .leftJoin(profiles, and(eq(profiles.id, memberGroupMembers.profileId), eq(profiles.orgId, orgId)))
    .where(eq(memberGroups.orgId, orgId))
    .orderBy(asc(memberGroups.createdAt));

  const counts = await dbAdmin
    .select({ groupId: memberGroupMembers.groupId, memberCount: count(memberGroupMembers.id) })
    .from(memberGroupMembers)
    .where(and(eq(memberGroupMembers.orgId, orgId), eq(memberGroupMembers.status, "active")))
    .groupBy(memberGroupMembers.groupId);
  const countByGroup = new Map(counts.map((c) => [c.groupId, Number(c.memberCount)]));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    leaderProfileId: r.leaderProfileId,
    // `""` is not nullish, so `??` would not fall through — check emptiness.
    leaderName: r.leaderProfileId
      ? r.leaderName?.trim() || `${r.leaderFirstName ?? ""} ${r.leaderLastName ?? ""}`.trim() || null
      : null,
    leaderEmail: r.leaderEmail ?? null,
    memberCount: countByGroup.get(r.id) ?? 0,
    createdAt: r.createdAt,
  }));
}

export interface GroupRosterRow {
  groupId: string;
  membershipId: string;
  profileId: string;
  role: string;
  status: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  profileStatus: string | null;
}

/**
 * Membership rows for EVERY group in the org, joined to profile display fields.
 *
 * One query for all groups rather than one per group — the admin page renders
 * every group's roster, so a per-group query is an N+1 that grows with the camp.
 */
export async function listAllGroupRosters(orgId: string): Promise<GroupRosterRow[]> {
  return dbAdmin
    .select({
      groupId: memberGroupMembers.groupId,
      membershipId: memberGroupMembers.id,
      profileId: memberGroupMembers.profileId,
      role: memberGroupMembers.role,
      status: memberGroupMembers.status,
      name: profiles.name,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      email: profiles.email,
      profileStatus: profiles.status,
    })
    .from(memberGroupMembers)
    .innerJoin(profiles, and(eq(profiles.id, memberGroupMembers.profileId), eq(profiles.orgId, orgId)))
    .where(eq(memberGroupMembers.orgId, orgId))
    .orderBy(asc(memberGroupMembers.role), asc(profiles.lastName));
}

/** Membership rows for a single group (org-scoped). */
export async function listGroupRoster(groupId: string, orgId: string) {
  return dbAdmin
    .select({
      membershipId: memberGroupMembers.id,
      profileId: memberGroupMembers.profileId,
      role: memberGroupMembers.role,
      status: memberGroupMembers.status,
      name: profiles.name,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      email: profiles.email,
      profileStatus: profiles.status,
    })
    .from(memberGroupMembers)
    .innerJoin(profiles, and(eq(profiles.id, memberGroupMembers.profileId), eq(profiles.orgId, orgId)))
    .where(and(eq(memberGroupMembers.groupId, groupId), eq(memberGroupMembers.orgId, orgId)))
    .orderBy(asc(memberGroupMembers.role), asc(profiles.lastName));
}

/** Assert a profile exists in this org, returning it. Guards every write below
 *  against a cross-org or non-existent target. */
async function requireOrgProfile(profileId: string, orgId: string) {
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, name: true, firstName: true, lastName: true, email: true },
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
  });
  if (!profile) throw new NotFoundError("That member isn't in this camp.");
  return profile;
}

/** Assert a group exists in this org. */
export async function requireOrgGroup(groupId: string, orgId: string) {
  const group = await dbAdmin.query.memberGroups.findFirst({
    where: and(eq(memberGroups.id, groupId), eq(memberGroups.orgId, orgId)),
  });
  if (!group) throw new NotFoundError("Group");
  return group;
}

export interface CreateGroupWithLeaderInput {
  orgId: string;
  name: string;
  leaderProfileId: string;
}

/**
 * Create a group and enroll the designated leader, atomically.
 *
 * Both rows are written in one transaction: the group, and the leader's
 * `role='leader'` membership. Writing only the group would produce a LEADERLESS
 * group, because authorization resolves leadership from the membership row and
 * never from `member_groups.leader_profile_id`.
 */
export async function createGroupWithLeader(input: CreateGroupWithLeaderInput): Promise<{ id: string }> {
  const { orgId, leaderProfileId } = input;
  const name = input.name.trim();
  if (!name) throw new ValidationError("Group name is required.");

  await requireOrgProfile(leaderProfileId, orgId);

  // Fast path: a clear message without hitting the DB constraint in the common case.
  const existing = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { id: true },
    where: and(
      eq(memberGroupMembers.profileId, leaderProfileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  if (existing) throw new ConflictError(ALREADY_IN_A_GROUP);

  try {
    return await dbAdmin.transaction(async (tx) => {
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
  } catch (err) {
    // The check above is a read outside this transaction, so it is TOCTOU: two
    // concurrent creates naming the same leader both pass it and the second
    // violates `member_group_members_one_active_per_member`. The index is the
    // authoritative guard — translate its 23505 into the same ConflictError so
    // the loser gets the real reason instead of a generic failure. Both inserts
    // are in one transaction, so the orphan group is rolled back with it.
    if (isUniqueViolation(err)) throw new ConflictError(ALREADY_IN_A_GROUP);
    throw err;
  }
}

/** Rename a group (org-scoped). */
export async function renameGroup(groupId: string, orgId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new ValidationError("Group name is required.");
  await requireOrgGroup(groupId, orgId);
  await dbAdmin
    .update(memberGroups)
    .set({ name: trimmed, updatedAt: new Date().toISOString() })
    .where(and(eq(memberGroups.id, groupId), eq(memberGroups.orgId, orgId)));
}

/**
 * Move leadership to another ACTIVE member of the same group.
 *
 * The new leader must already be in the group: a profile can hold only one
 * active membership per org, so promoting an outsider would require removing
 * them from their current group first — a separate, explicit action.
 *
 * Demotion and promotion happen in one transaction. A partial failure would
 * leave the group with two leaders or none, and `resolveLedGroupId` assumes at
 * most one.
 */
export async function transferGroupLeadership(
  groupId: string,
  orgId: string,
  newLeaderProfileId: string,
): Promise<void> {
  await requireOrgGroup(groupId, orgId);
  await requireOrgProfile(newLeaderProfileId, orgId);

  const target = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { id: true, role: true },
    where: and(
      eq(memberGroupMembers.groupId, groupId),
      eq(memberGroupMembers.profileId, newLeaderProfileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  if (!target) throw new ValidationError("The new leader must already be an active member of this group.");
  if (target.role === "leader") return;

  await dbAdmin.transaction(async (tx) => {
    // Demote every other ACTIVE leader first, so the group never briefly has two.
    // Scoped to active rows so a historical declined/pending leader row is left
    // as history rather than rewritten — it is inert either way, since
    // resolveLedGroupId requires role='leader' AND status='active'.
    await tx
      .update(memberGroupMembers)
      .set({ role: "member", updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(memberGroupMembers.groupId, groupId),
          eq(memberGroupMembers.orgId, orgId),
          eq(memberGroupMembers.role, "leader"),
          eq(memberGroupMembers.status, "active"),
          ne(memberGroupMembers.profileId, newLeaderProfileId),
        ),
      );
    // The `status` predicate matters here: the target was read before this
    // transaction, so without it a membership declined in between would be
    // promoted to leader — inert today, but it would silently become a real
    // leader if that row were ever reactivated.
    await tx
      .update(memberGroupMembers)
      .set({ role: "leader", updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(memberGroupMembers.groupId, groupId),
          eq(memberGroupMembers.profileId, newLeaderProfileId),
          eq(memberGroupMembers.orgId, orgId),
          eq(memberGroupMembers.status, "active"),
        ),
      );
    // Keep the denormalized pointer in sync for display. Authorization does not
    // read it (PLA-969 follow-up), but a stale pointer is misleading in admin UI.
    await tx
      .update(memberGroups)
      .set({ leaderProfileId: newLeaderProfileId, updatedAt: new Date().toISOString() })
      .where(and(eq(memberGroups.id, groupId), eq(memberGroups.orgId, orgId)));
  });
}
