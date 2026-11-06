import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  checkPlanLimit,
  runWithOrgLock,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/db/plan-limits";
import { campYears, memberCampYears, profileEditLogs, profiles, summerCampRsvps } from "@playa-os/db/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { cancelMeetingRsvp, MeetingRsvpNotParticipantError, setMeetingRsvp } from "../meetings/rsvp";
import { upsertCampYear } from "../queries/camp-years";
import { cancelSummerCampRsvp, upsertSummerCampRsvp } from "../summer-camp/rsvp";
import { createAdminMember } from "./admin-import";
import {
  AdminMemberError,
  assertAdminMemberTransition,
  authorizeMemberPrivilegeChange,
  requireFullAdmin,
} from "./admin-member-permissions";
import { type AdminMemberOperation, adminMemberOperationSchema } from "./admin-operations-schema";
import { lockMemberYear, syncMainEventParticipation } from "./main-event-sync";
import { getMemberSelfProfile } from "./self-profile";

export { AdminMemberError } from "./admin-member-permissions";
export interface AdminMemberActor {
  orgId: string;
  profileId: string;
}
const adminRole = (role: string | null) => role === "admin" || role === "super_admin";
async function audit(
  tx: Tx,
  orgId: string,
  profileId: string,
  editorUserId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(after))
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(value ?? null))
      changes[key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)] = {
        from: before[key] ?? null,
        to: value ?? null,
      };
  if (Object.keys(changes).length) await tx.insert(profileEditLogs).values({ orgId, profileId, editorUserId, changes });
}
/** Year-scoped edits default to the active camp year; an explicit year must already exist. */
async function targetYear(tx: Tx, orgId: string, year?: number) {
  const row = await tx.query.campYears.findFirst({
    where: and(
      eq(campYears.orgId, orgId),
      year === undefined ? eq(campYears.status, "active") : eq(campYears.year, year),
    ),
  });
  if (!row)
    throw new AdminMemberError(
      "validation",
      year === undefined ? "No active camp year; pass a year" : `Camp year ${year} not found`,
    );
  return row.year;
}
/**
 * Profile FK columns `deleteCampProfile` clears before deleting the profile: every
 * NO ACTION / RESTRICT FK must appear here or in `PROFILE_DELETE_REMOVED_ROWS`, or the
 * delete fails at runtime. `admin-operations.fk-coverage.test.ts` checks both lists
 * against the Drizzle schema. `payments.user_id` cascades but is nulled to keep the
 * financial row.
 */
export const PROFILE_DELETE_NULLED_COLUMNS = [
  ["applications", "assigned_interviewer_id"],
  ["bike_inventory", "current_renter_id"],
  ["bike_inventory", "owner_id"],
  ["bike_rentals", "checked_out_by"],
  ["bike_rentals", "returned_to"],
  ["dues_payments", "paid_by_user_id"],
  ["dues_payments", "user_id"],
  ["event_requirement_completions", "completed_by_profile_id"],
  ["payments", "user_id"],
  ["shift_signups", "signed_up_by_user_id"],
  ["inventory_audit_logs", "audited_by"],
  ["inventory_items", "audited_by"],
  ["inventory_transactions", "performed_by"],
  ["kitchen_daily_notes", "created_by"],
  ["meetings", "created_by"],
  ["member_add_ons", "attested_by"],
  ["menu_items", "created_by"],
  ["refund_events", "linked_by"],
  ["shopping_items", "assignee_id"],
  ["tasks", "assignee_id"],
  ["tasks", "completed_by"],
] as const;
/** Rows owned by the profile through a NOT NULL restrictive FK; deleted with it. */
export const PROFILE_DELETE_REMOVED_ROWS = [
  ["account_merge_logs", "primary_profile_id"],
  ["admin_team_members", "user_id"],
  ["checkin_log", "user_id"],
  ["email_broadcast_recipients", "user_id"],
  ["task_comments", "user_id"],
] as const;
/** Explicit restrictive FKs; preserve financial rows, and never remove the shared auth account. */
async function deleteCampProfile(tx: Tx, orgId: string, profileId: string) {
  const bookings = await tx.execute(
    sql`select b.id from interview_bookings b join interviewers i on i.id = b.interviewer_id and i.org_id = ${orgId} where b.org_id = ${orgId} and i.user_id = ${profileId} limit 1`,
  );
  if (bookings.length)
    throw new AdminMemberError(
      "conflict",
      "This member has interviewer booking history; deactivate the camp profile instead",
    );
  for (const [table, column] of PROFILE_DELETE_NULLED_COLUMNS)
    await tx.execute(
      sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = null where org_id = ${orgId} and ${sql.identifier(column)} = ${profileId}`,
    );
  for (const [table, column] of PROFILE_DELETE_REMOVED_ROWS)
    await tx.execute(
      sql`delete from ${sql.identifier(table)} where org_id = ${orgId} and ${sql.identifier(column)} = ${profileId}`,
    );
  await tx.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
}
async function validateRsvpTarget(actor: AdminMemberActor, profileId?: string) {
  const acting = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, actor.profileId), eq(profiles.orgId, actor.orgId)),
  });
  requireFullAdmin(acting);
  if (profileId) {
    const target = await dbAdmin.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, actor.orgId)),
    });
    if (!target) throw new AdminMemberError("not_found", "Member not found");
  }
}
export async function runAdminMemberOperation(
  actor: AdminMemberActor,
  raw: AdminMemberOperation,
): Promise<{ profileId?: string; success: true }> {
  const input = adminMemberOperationSchema.parse(raw);
  if (input.action === "invite") return { profileId: await createAdminMember(actor, input), success: true };
  if (input.action === "summer_cancel") {
    await validateRsvpTarget(actor);
    const row = await dbAdmin.query.summerCampRsvps.findFirst({
      where: and(eq(summerCampRsvps.id, input.rsvpId), eq(summerCampRsvps.orgId, actor.orgId)),
    });
    if (!row) throw new AdminMemberError("not_found", "RSVP not found");
    await cancelSummerCampRsvp({ orgId: actor.orgId, profileId: row.userId, eventId: row.eventId });
    return { profileId: row.userId, success: true };
  }
  if (input.action === "summer_rsvp" || input.action === "meeting_rsvp" || input.action === "meeting_cancel") {
    await validateRsvpTarget(actor, input.profileId);
    if (input.action === "summer_rsvp") await upsertSummerCampRsvp({ ...input, orgId: actor.orgId });
    else if (input.action === "meeting_rsvp") {
      const saved = await setMeetingRsvp({ ...input, db: dbAdmin, orgId: actor.orgId }).catch((error: unknown) => {
        if (error instanceof MeetingRsvpNotParticipantError) throw new AdminMemberError("forbidden", error.message);
        throw error;
      });
      if (!saved) throw new AdminMemberError("not_found", "Meeting option not found");
    } else await cancelMeetingRsvp({ ...input, db: dbAdmin, orgId: actor.orgId });
    return { profileId: input.profileId, success: true };
  }
  return runWithOrgLock(actor.orgId, async (tx) => {
    const rows = await tx
      .select()
      .from(profiles)
      .where(and(eq(profiles.orgId, actor.orgId), inArray(profiles.id, [actor.profileId, input.profileId])))
      .orderBy(profiles.id)
      .for("update");
    const acting = rows.find((row) => row.id === actor.profileId);
    requireFullAdmin(acting);
    if (!acting) throw new AdminMemberError("forbidden", "Admin not found");
    const target = rows.find((row) => row.id === input.profileId);
    if (!target) throw new AdminMemberError("not_found", "Member not found");
    authorizeMemberPrivilegeChange(acting, target, input);
    if (input.action === "delete") {
      if (input.profileId === actor.profileId)
        throw new AdminMemberError("validation", "Cannot delete your own admin profile");
      await deleteCampProfile(tx, actor.orgId, input.profileId);
      return { profileId: input.profileId, success: true as const };
    }
    if (input.action === "role" || input.action === "status" || input.action === "admin_roles") {
      const update =
        input.action === "role"
          ? { role: input.role }
          : input.action === "status"
            ? { status: input.status }
            : { adminRoles: [...new Set(input.adminRoles)] };
      if (input.action === "status") assertAdminMemberTransition(target.status, input.status);
      const status = "status" in update ? update.status : target.status;
      const role = "role" in update ? update.role : target.role;
      if (statusCountsAgainstMemberCap(status ?? "") && !statusCountsAgainstMemberCap(target.status ?? ""))
        await checkPlanLimit(actor.orgId, "members", tx);
      if (
        adminRole(role ?? null) &&
        statusCountsAgainstAdminCap(status ?? "") &&
        !(adminRole(target.role) && statusCountsAgainstAdminCap(target.status ?? ""))
      )
        await checkPlanLimit(actor.orgId, "admins", tx);
      await tx
        .update(profiles)
        .set(update)
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, actor.orgId)));
      await audit(tx, actor.orgId, input.profileId, actor.profileId, target, update);
    } else {
      const profilePatch = input.action === "profile" ? (input.profile ?? {}) : {};
      const yearPatch =
        input.action === "attendance"
          ? { attendanceResponse: input.attendanceResponse }
          : input.action === "bike_interest"
            ? {
                wantsBikeRental: input.wantsBikeRental,
                bikeTypePreference: input.wantsBikeRental ? input.bikeTypePreference : null,
              }
            : (input.campYear ?? {});
      if ("referredByUserId" in profilePatch && profilePatch.referredByUserId) {
        const ref = await tx.query.profiles.findFirst({
          where: and(eq(profiles.id, profilePatch.referredByUserId), eq(profiles.orgId, actor.orgId)),
        });
        if (!ref || ref.id === target.id) throw new AdminMemberError("validation", "Invalid camp referrer");
      }
      if (Object.keys(profilePatch).length) {
        await tx
          .update(profiles)
          .set(profilePatch)
          .where(and(eq(profiles.id, target.id), eq(profiles.orgId, actor.orgId)));
        await audit(tx, actor.orgId, target.id, actor.profileId, target, profilePatch);
      }
      if (Object.keys(yearPatch).length) {
        const year = await targetYear(tx, actor.orgId, input.year);
        await lockMemberYear(tx, { orgId: actor.orgId, profileId: target.id, year });
        // Locked: a member travel write that skips the advisory lock must not land between this
        // read and the reconciling upsert, or the snapshot would overwrite it with stale values.
        const [before] = await tx
          .select()
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.orgId, actor.orgId),
              eq(memberCampYears.userId, target.id),
              eq(memberCampYears.year, year),
            ),
          )
          .for("update")
          .limit(1);
        await upsertCampYear(target.id, year, actor.orgId, yearPatch, tx);
        await syncMainEventParticipation(tx, actor.orgId, target.id, year, yearPatch, before);
        await audit(tx, actor.orgId, target.id, actor.profileId, before ?? {}, yearPatch);
      }
    }
    return { profileId: input.profileId, success: true as const };
  });
}
export async function getAdminMemberDetail(orgId: string, profileId: string, year?: number) {
  return getMemberSelfProfile(orgId, profileId, year);
}
export async function getAdminMemberHistory(orgId: string, profileId: string) {
  const logs = await dbAdmin
    .select({
      id: profileEditLogs.id,
      editorUserId: profileEditLogs.editorUserId,
      changes: profileEditLogs.changes,
      createdAt: profileEditLogs.createdAt,
      editorName: profiles.name,
    })
    .from(profileEditLogs)
    .leftJoin(profiles, and(eq(profiles.id, profileEditLogs.editorUserId), eq(profiles.orgId, orgId)))
    .where(and(eq(profileEditLogs.orgId, orgId), eq(profileEditLogs.profileId, profileId)))
    .orderBy(desc(profileEditLogs.createdAt))
    .limit(20);
  return logs.map(({ editorUserId: _editorUserId, ...row }) => ({ ...row, editorName: row.editorName ?? "Unknown" }));
}
