import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { type memberCampYears, profileEditLogs, profiles } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { lockAnnualYearRow, type MainEventYearPatch, syncMainEventParticipation } from "../members/main-event-sync";
import { getActiveYear } from "./active-year";
import { upsertCampYear } from "./camp-years";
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
  /** Defaults to the org's active camp year; only used for the camp-year fields. */
  year?: number;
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

  // 3. Resolve the camp year BEFORE any write. Doing it lazily between the two writes meant a
  // request carrying both profile AND camp-year fields could persist the profile half and THEN
  // throw on a missing active year — a partial cross-table write, on a path the caller is told
  // was rejected. Validate everything that can fail up front so the writes below are the only
  // fallible step.
  let campYear: number | undefined;
  if (updatedCampYearFields.length > 0) {
    // Year from camp data, not the server clock (the camp's operating year can differ).
    campYear = input.year ?? (await getActiveYear(orgId))?.year;
    if (!campYear) throw new ValidationError("No active camp year — arrival/departure can't be set yet.");
  }

  // 4. Writes are org-scoped in the WHERE, so a target id from another org can't be reached even
  // if the relationship gate were ever loosened. Keep the profile row and camp-year row atomic:
  // callers should never see "save failed" after only half of the cross-table edit committed.
  if (updatedProfileFields.length > 0 || campYear !== undefined) {
    await dbAdmin.transaction(async (tx) => {
      if (updatedProfileFields.length > 0) {
        await tx
          .update(profiles)
          .set({ ...profileUpdate, updatedAt: new Date().toISOString() })
          .where(and(eq(profiles.id, targetProfileId), eq(profiles.orgId, orgId)));
      }

      if (campYear !== undefined) {
        // UPSERT, not UPDATE: a member ingested in Slice 2 has a profile + membership but NO
        // camp-year row yet, so a bare UPDATE matches zero rows and silently discards the leader's
        // edit while the UI reports success. upsertCampYear owns the (user_id, year, org_id)
        // conflict target, so the row is created on first edit and merged thereafter.
        await writeCampYear(tx, orgId, targetProfileId, campYear, campYearUpdate);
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

/** The leader-editable camp-year fields that also live on the year's main event (all of them today). */
function toMainEventPatch(update: Partial<typeof memberCampYears.$inferInsert>): MainEventYearPatch {
  const patch: MainEventYearPatch = {};
  if (update.arrivalDate !== undefined) patch.arrivalDate = update.arrivalDate;
  if (update.departureDate !== undefined) patch.departureDate = update.departureDate;
  return patch;
}

/**
 * Upserts the annual row and mirrors the edit onto the year's main event in the same transaction
 * (playa-0i3qp.25): event reads no longer fall back to `member_camp_years`, so an annual-only write
 * would leave the event showing the member's older dates. The sync never creates a participation.
 */
async function writeCampYear(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
  update: Partial<typeof memberCampYears.$inferInsert>,
): Promise<void> {
  const before = await lockAnnualYearRow(tx, orgId, profileId, year);
  await upsertCampYear(profileId, year, orgId, update, tx);
  const eventPatch = toMainEventPatch(update);
  if (Object.keys(eventPatch).length > 0)
    await syncMainEventParticipation(tx, orgId, profileId, year, eventPatch, before, update);
}

export type { LeaderEditableCampYearField, LeaderEditableProfileField };
