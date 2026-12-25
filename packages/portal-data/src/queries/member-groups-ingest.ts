import { dbAdmin } from "@playa-os/db/client";
import { memberGroupMembers } from "@playa-os/db/schema";
import { and, eq, ne } from "drizzle-orm";

import { createMemberForOrg, type MemberWriteResult } from "../members/admin";
import { getLeadGroup } from "./member-groups";
import { hasDeclinedGroup } from "./member-groups-lifecycle";
import { getProfileByEmail } from "./profiles";

/**
 * Leader ingest for camp member groups (Slice 2, PLA-970). Lets a group leader
 * bring a member into their group — a household/RV/crew joins as a unit,
 * collapsing N onboardings into one leader action.
 *
 * Reuses the existing rails: `createMemberForOrg` for a brand-new person (created
 * with status `registered`, which does NOT count against the member cap — see
 * `ACTIVE_PROFILE_STATUSES = ["approved","active"]` — so bulk crew ingest can't trip
 * the plan cap until members actually activate), and links an already-existing
 * org member into the group instead of duplicating them. The welcome/invite
 * email is the CALLER's job (portal-data can't import the portal-app
 * `enqueueInviteEmail`): the result's `created` flag signals a new profile that
 * should be invited (mirrors the PLA-530 create-then-invite-after-commit split).
 */

export interface AddMemberToGroupInput {
  orgId: string;
  /** The acting leader — must lead a group in this org. */
  leaderProfileId: string;
  /** `null` for a member with no address — they simply can't be invited (ADR-060). */
  email: string | null;
  firstName: string;
  lastName: string;
  phone?: string | null;
}

export type AddMemberToGroupResult = MemberWriteResult<{
  profileId: string;
  groupId: string;
  /** True when a brand-new profile was created (→ the caller should send the invite email). */
  created: boolean;
}>;

export async function addMemberToGroup(input: AddMemberToGroupInput): Promise<AddMemberToGroupResult> {
  const { orgId, leaderProfileId, email, firstName, lastName, phone } = input;

  const group = await getLeadGroup(leaderProfileId, orgId);
  if (!group) {
    return { ok: false, code: "validation", error: "You don't lead a member group in this camp." };
  }

  // Create-or-find the member profile. New profiles are `registered` (cap-free).
  // De-duplication is BY EMAIL, so a member with no address can never match an
  // existing profile — every address-less add creates a new roster entry, which is
  // correct: there is nothing to identify them by.
  const existing = email ? await getProfileByEmail(email, orgId) : null;
  let profileId: string;
  let created: boolean;
  if (existing) {
    profileId = existing.id;
    created = false;
  } else {
    const result = await createMemberForOrg({
      db: dbAdmin,
      orgId,
      actorProfileId: leaderProfileId,
      firstName,
      lastName,
      email,
      phone: phone ?? null,
      role: "member",
      status: "registered",
    });
    if (!result.ok) return result;
    profileId = result.value.profileId;
    created = true;
  }

  // Enforce "one active group per member" (mirrors the partial-unique index):
  // link only if the member isn't already active in a group.
  const activeMembership = await dbAdmin.query.memberGroupMembers.findFirst({
    columns: { groupId: true },
    where: and(
      eq(memberGroupMembers.profileId, profileId),
      eq(memberGroupMembers.orgId, orgId),
      eq(memberGroupMembers.status, "active"),
    ),
  });
  if (activeMembership) {
    if (activeMembership.groupId === group.id) {
      // Already in this group — idempotent no-op.
      return { ok: true, value: { profileId, groupId: group.id, created } };
    }
    return { ok: false, code: "conflict", error: "This member is already an active member of another group." };
  }

  // A DECLINED membership is a decision, not a stale row (PLA-976). Re-adding must not
  // silently reverse it.
  //
  // The fast-path read below is only for the message: it is a separate statement from the
  // upsert, so it is TOCTOU — a member can decline in between and the upsert would flip
  // them back to active. The `setWhere` on the conflict clause is the real guard, since
  // Postgres evaluates it against the CURRENT row while holding it.
  //
  // Worded neutrally on purpose: `declined` is set both when the member leaves and when
  // the leader removes them, and the schema does not record which. Saying "they left"
  // would attribute intent the data cannot support.
  const declinedMessage = "This member is no longer in your group. They'll need to rejoin themselves.";
  if (await hasDeclinedGroup(profileId, group.id, orgId)) {
    return { ok: false, code: "conflict", error: declinedMessage };
  }

  // Insert, or ACTIVATE an existing non-active row for this same group. A (group, profile) row can
  // already exist as `pending` (the column default — any prior invite); the active lookup above
  // misses those, so `onConflictDoNothing` would silently leave the member non-active while we
  // returned success. Upserting to `active` matches the leader's intent. `role` is left untouched
  // so re-adding an existing group leader can't demote them.
  //
  // `setWhere` makes the decline stick under concurrency: the DO UPDATE is skipped for a
  // declined row, so nothing is RETURNED and we report the conflict rather than silently
  // reactivating them.
  const [written] = await dbAdmin
    .insert(memberGroupMembers)
    .values({
      orgId,
      groupId: group.id,
      profileId,
      role: "member",
      invitedBy: leaderProfileId,
      status: "active",
    })
    .onConflictDoUpdate({
      target: [memberGroupMembers.groupId, memberGroupMembers.profileId],
      set: { status: "active", invitedBy: leaderProfileId, updatedAt: new Date().toISOString() },
      setWhere: ne(memberGroupMembers.status, "declined"),
    })
    .returning({ id: memberGroupMembers.id });

  if (!written) {
    return { ok: false, code: "conflict", error: declinedMessage };
  }

  return { ok: true, value: { profileId, groupId: group.id, created } };
}
