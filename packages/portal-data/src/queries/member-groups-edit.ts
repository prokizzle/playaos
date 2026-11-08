import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, type memberCampYears, profileEditLogs, profiles } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { lockOrgKeyShare } from "../participation/org-lock";
import { type ParticipationPatch, type ParticipationScope, writeParticipation } from "../participation/write";
import { assertLeadsGroupContaining } from "./member-groups";

/**
 * Leader edits a group member's logistics/contact info (Slice 3, PLA-971).
 *
 * The leader is the single point of contact for their crew, so they can maintain the
 * logistics fields the camp actually needs — without ever touching identity or authorization.
 *
 * Two hard boundaries:
 *  1. RELATIONSHIP — every call goes through {@link assertLeadsGroupContaining}, which throws
 *     unless the actor leads a group the target is an ACTIVE member of, org-scoped. Cross-group
 *     and cross-org targets are rejected there, not here.
 *  2. FIELDS — the allowlist below is enforced by CONSTRUCTION: the update object is built by
 *     picking allowed keys, and any key outside the allowlist is REJECTED (not silently
 *     dropped) so a caller can never quietly believe it changed something it didn't.
 *
 * Members keep full self-service on their own profile; leader edits are additive.
 */

/** Profile columns a group leader may edit. */
export const LEADER_EDITABLE_PROFILE_FIELDS = [
  "phone",
  "dietaryRestrictions",
  "hasEpipen",
  "tshirtSize",
  "emergencyContactName",
  "emergencyContactRelationship",
  "emergencyContactPhone",
] as const;

/** Camp-year columns a group leader may edit (year-scoped travel logistics). */
export const LEADER_EDITABLE_CAMP_YEAR_FIELDS = ["arrivalDate", "departureDate"] as const;

type LeaderEditableProfileField = (typeof LEADER_EDITABLE_PROFILE_FIELDS)[number];
type LeaderEditableCampYearField = (typeof LEADER_EDITABLE_CAMP_YEAR_FIELDS)[number];

/**
 * Identity / authorization columns a leader must NEVER be able to write, listed explicitly so the
 * intent is greppable and a future column rename fails loudly here rather than silently widening
 * the boundary. (Enforcement is the allowlist above — this is documentation + a test anchor.)
 */
export const LEADER_FORBIDDEN_FIELDS = [
  "role",
  "status",
  "email",
  "supabaseUserId",
  "referralCode",
  "adminRoles",
  "isDeveloper",
  "orgId",
  "id",
] as const;

export interface LeaderEditableFields {
  phone?: string | null;
  dietaryRestrictions?: string[] | null;
  hasEpipen?: boolean | null;
  tshirtSize?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  arrivalDate?: string | null;
  departureDate?: string | null;
}

export interface UpdateGroupMemberProfileInput {
  leaderProfileId: string;
  targetProfileId: string;
  orgId: string;
  fields: LeaderEditableFields;
  /**
   * The resolved scope the arrival/departure fields belong to (ADR-132): an event, or a legacy
   * year. The caller resolves it; this never picks a year itself.
   */
  scope: ParticipationScope;
}

const PROFILE_FIELD_SET = new Set<string>(LEADER_EDITABLE_PROFILE_FIELDS);
const CAMP_YEAR_FIELD_SET = new Set<string>(LEADER_EDITABLE_CAMP_YEAR_FIELDS);

export interface UpdateGroupMemberProfileResult {
  groupId: string;
  updatedProfileFields: LeaderEditableProfileField[];
  updatedCampYearFields: LeaderEditableCampYearField[];
}

/**
 * Apply a leader's edit to one of their group members. Throws {@link ForbiddenError} when the
 * actor doesn't lead a group containing the target (incl. cross-org), and {@link ValidationError}
 * when any field falls outside the allowlist.
 */
export async function updateGroupMemberProfile(
  input: UpdateGroupMemberProfileInput,
): Promise<UpdateGroupMemberProfileResult> {
  const { leaderProfileId, targetProfileId, orgId, fields } = input;

  // 1. Relationship gate first — never touch data before authorization.
  const groupId = await assertLeadsGroupContaining(leaderProfileId, targetProfileId, orgId);

  // 2. Reject anything outside the allowlist, before building any update.
  // Typed against the tables so `.set()` keeps Drizzle's column/value checking; the dynamic
  // key assignment is the one spot that needs a cast, and it is already allowlist-gated below.
  const profileUpdate: Partial<typeof profiles.$inferInsert> = {};
  const campYearUpdate: Partial<typeof memberCampYears.$inferInsert> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue; // absent = "don't touch", distinct from an explicit null
    if (PROFILE_FIELD_SET.has(key)) {
      (profileUpdate as Record<string, unknown>)[key] = value;
    } else if (CAMP_YEAR_FIELD_SET.has(key)) {
      (campYearUpdate as Record<string, unknown>)[key] = value;
    } else {
      throw new ValidationError(`Field "${key}" can't be edited by a group leader.`);
    }
  }

  const updatedProfileFields = Object.keys(profileUpdate) as LeaderEditableProfileField[];
  const updatedCampYearFields = Object.keys(campYearUpdate) as LeaderEditableCampYearField[];

  // 3. Writes are org-scoped in the WHERE, so a target id from another org can't be reached even
  // if the relationship gate were ever loosened. Keep the profile row and the participation atomic:
  // callers should never see "save failed" after only half of the cross-table edit committed.
  if (updatedProfileFields.length > 0 || updatedCampYearFields.length > 0) {
    await dbAdmin.transaction(async (tx) => {
      // The org before the profile: the participation write below takes the org through its inserts'
      // foreign keys, and an admin member edit holding the org FOR UPDATE waits for this profile.
      if (updatedCampYearFields.length > 0) await lockOrgKeyShare(tx, orgId);
      if (updatedProfileFields.length > 0) {
        await tx
          .update(profiles)
          .set({ ...profileUpdate, updatedAt: new Date().toISOString() })
          .where(and(eq(profiles.id, targetProfileId), eq(profiles.orgId, orgId)));
      }
      if (updatedCampYearFields.length > 0) {
        await writeTravelDates(tx, { orgId, profileId: targetProfileId, scope: input.scope }, campYearUpdate);
      }
    });
  }

  // Audit trail (PLA-973). The ADMIN edit path has always logged to profile_edit_logs;
  // the leader path did not, so a member had no way to see what was changed on their
  // behalf and an admin had no record of it. Best-effort: the edit already committed, so
  // a logging failure must not surface as a failed edit.
  try {
    await dbAdmin.insert(profileEditLogs).values({
      orgId,
      profileId: targetProfileId,
      editorUserId: leaderProfileId,
      changes: { ...profileUpdate, ...campYearUpdate },
    });
  } catch (err) {
    logError(err, {
      action: "updateGroupMemberProfile.audit",
      extra: { orgId, targetProfileId, leaderProfileId },
    });
  }

  return { groupId, updatedProfileFields, updatedCampYearFields };
}

/**
 * Writes arrival/departure through the shared participation writer (ADR-128, ADR-132). On the
 * `{ year }` path it upserts the annual row (a freshly ingested member has none yet) and mirrors
 * the year's main event; on the `{ eventId }` path it writes that event's participation. It takes
 * the annual-year and participation locks itself, so this caller adds none.
 *
 * Seat release stays inline (no `deferSeatRelease`): the defer exists for callers that make a
 * foreign-key-checked write AFTER the participation write, because that write's KEY SHARE locks on
 * organizations/profiles must come before the shift locks the release takes. Here the profile
 * update is the transaction's only other write and it runs BEFORE this one; the audit insert runs
 * after commit, outside the transaction. So the release is already the last lock taken.
 *
 * The edit never creates a participation (`create: false`). On the event path a member with no
 * participation, or one whose status members can't see, is an error, thrown inside the
 * transaction so the profile half rolls back too.
 */
async function writeTravelDates(
  tx: Tx,
  target: { orgId: string; profileId: string; scope: ParticipationScope },
  update: Partial<typeof memberCampYears.$inferInsert>,
): Promise<void> {
  const patch: ParticipationPatch = {};
  if (update.arrivalDate !== undefined) patch.arrivalDate = update.arrivalDate;
  if (update.departureDate !== undefined) patch.departureDate = update.departureDate;

  const result = await writeParticipation(tx, target, patch, { create: false });
  if (!("eventId" in target.scope)) return;
  const registered =
    result.event.status === "written" && (await isVisibleParticipation(tx, target.orgId, result.event.participationId));
  if (!registered) {
    throw new ValidationError(
      `${await memberName(tx, target.orgId, target.profileId)} isn't registered for this event`,
    );
  }
}

/**
 * A withdrawn or otherwise hidden participation is not a registration the leader may edit: the
 * dashboard lists that member as not registered, so a crafted form must not change their dates.
 * Read AFTER the write on purpose: `writeParticipation` already holds this row's lock, and reading
 * it FOR UPDATE beforehand would take the participation lock ahead of the member-year lock and
 * break the shared lock order (profiles, `lockMemberYear`, then rows). Throwing here rolls back the
 * participation write, any seat release and the profile half together.
 */
async function isVisibleParticipation(tx: Tx, orgId: string, participationId: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: eventParticipations.status })
    .from(eventParticipations)
    .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, participationId)))
    .limit(1);
  return row !== undefined && (MEMBER_VISIBLE_PARTICIPATION_STATUSES as readonly string[]).includes(row.status);
}

async function memberName(tx: Tx, orgId: string, profileId: string): Promise<string> {
  const [row] = await tx
    .select({ name: profiles.name, firstName: profiles.firstName, lastName: profiles.lastName })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  return row?.name?.trim() || `${row?.firstName ?? ""} ${row?.lastName ?? ""}`.trim() || "This member";
}

export type { LeaderEditableCampYearField, LeaderEditableProfileField };
