import { lockShiftForSignup, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  events,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { format, parseISO } from "date-fns";
import { and, eq, inArray, isNull, type SQL } from "drizzle-orm";

import { generateICS } from "../calendar/ical";
import { sendBulkEmails } from "../email/client";
import { getEmailSendProps } from "../email/email-content";
import { ShiftAssignmentNotificationEmail } from "../email/templates/shift-assignment-notification";
import { sendPush } from "../notifications/push";
import { getActiveYear } from "../queries/active-year";
import { ShiftAdminOperationError } from "./admin-operations";
import { logShiftOverAssign } from "./over-assign";
import { type ShiftScope, shiftScopeWhere } from "./scope";
import { isNotParticipantError } from "./signup";
import { validateShiftAssignment } from "./utils";

export type ShiftAdminWorkflow =
  | { action: "assign_member"; shiftId: string; memberId: string; forceAssign?: boolean }
  | { action: "assign_shelter"; shiftId: string; shelterId: string; forceAssign?: boolean }
  | { action: "publish" };
export interface ShiftAdminWorkflowResult {
  assignedCount?: number;
  skippedCount?: number;
  notificationsSent?: number;
  notificationsFailed?: number;
  totalMembers?: number;
}

/** What the notification subject names: the event on the event path, else the camp year. */
async function scopeLabel(orgId: string, scope: ShiftScope): Promise<string> {
  if (!scope.eventId) return String(scope.year);
  const event = await dbAdmin.query.events.findFirst({
    columns: { name: true },
    where: and(eq(events.id, scope.eventId), eq(events.orgId, orgId)),
  });
  return event?.name ?? String(scope.year);
}

/**
 * Email and push confirmed assignments in one scope (ADR-132): an event's shifts only, or the
 * year's untagged shifts. `publish` also marks exactly that scope's shifts published.
 */
async function notifyAssignments(
  orgId: string,
  scope: ShiftScope,
  shiftId?: string,
  memberIds?: string[],
  publish = false,
) {
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new ShiftAdminOperationError("not_found", "Camp not found");
  const origin = org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
  const rows = await dbAdmin
    .select({
      shiftId: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      typeName: shiftTypes.name,
      memberId: profiles.id,
      email: profiles.email,
      name: profiles.name,
      role: shiftSignups.role,
    })
    .from(shifts)
    .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .innerJoin(shiftSignups, and(eq(shiftSignups.shiftId, shifts.id), eq(shiftSignups.orgId, orgId)))
    .innerJoin(profiles, and(eq(profiles.id, shiftSignups.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shifts.orgId, orgId),
        shiftScopeWhere(scope),
        eq(shiftSignups.status, "confirmed"),
        shiftId ? eq(shifts.id, shiftId) : undefined,
        memberIds ? inArray(profiles.id, memberIds) : undefined,
      ),
    );
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    if (row.email) groups.set(row.memberId, [...(groups.get(row.memberId) ?? []), row]);
  }
  if (publish && !groups.size)
    throw new ShiftAdminOperationError("validation", "No confirmed shift assignments to notify");
  const label = groups.size ? await scopeLabel(orgId, scope) : String(scope.year);
  const emails = [];
  for (const [memberId, assignments] of groups) {
    const first = assignments[0];
    if (!first.email) continue;
    const firstName = first.name?.split(" ")[0] || "Camper";
    const portalUrl = `${origin}/member/shifts`;
    const { subject, baseContent, templateContent } = await getEmailSendProps(
      "shift_assignment_notification",
      { firstName, portalUrl },
      { orgId, defaultSubject: `Your Shift Assignments for ${label}` },
    );
    const displayShifts = assignments.map((row) => ({
      shiftType: row.typeName,
      shiftDate: format(parseISO(row.shiftDate), "EEEE, MMMM d"),
      startTime: row.startTime?.slice(0, 5) || "09:00",
      endTime: row.endTime?.slice(0, 5) || "12:00",
      role: row.role || undefined,
    }));
    emails.push({
      to: first.email,
      memberId,
      subject,
      react: ShiftAssignmentNotificationEmail({
        firstName,
        shifts: displayShifts,
        portalUrl,
        content: templateContent,
        baseContent,
      }),
      ...(publish
        ? {
            attachments: [
              {
                filename: "shifts.ics",
                contentType: "text/calendar",
                content: generateICS(
                  assignments.map((row) => ({
                    uid: `shift-${row.shiftId}-${memberId}@${org.slug}`,
                    summary: `${row.typeName} — ${org.name}`,
                    date: row.shiftDate,
                    startTime: row.startTime?.slice(0, 5) || "09:00",
                    endTime: row.endTime?.slice(0, 5) || "12:00",
                    location: org.name,
                  })),
                ),
              },
            ],
          }
        : {}),
    });
  }
  if (publish)
    await dbAdmin
      .update(shifts)
      .set({ isPublished: true })
      .where(and(eq(shifts.orgId, orgId), shiftScopeWhere(scope)));
  let result = { succeeded: 0, failed: emails.length, total: emails.length };
  try {
    result = await sendBulkEmails(emails, "shift_assignment_notification", orgId);
  } catch (error) {
    logError(error, { action: "shiftAssignments.email", extra: { orgId, year: scope.year, eventId: scope.eventId } });
  }
  await sendPush({
    orgId,
    userIds: [...groups.keys()],
    title: publish ? "Your shift assignments" : "Shift assignment",
    body: "Your scheduled shifts are ready to view",
    category: "shift_assignment_notification",
    data: shiftId ? { shiftId } : undefined,
  });
  return { notificationsSent: result.succeeded, notificationsFailed: result.failed, totalMembers: groups.size };
}

interface TravelWindow {
  arrivalDate: string | null;
  departureDate: string | null;
}

/** The legacy publish scope for a caller that sends none: the configured camp year, never the clock. */
async function activeYearScope(orgId: string): Promise<ShiftScope> {
  const active = await getActiveYear(orgId);
  if (!active) throw new ShiftAdminOperationError("conflict", "No active camp year");
  return { year: active.year };
}

/**
 * Travel windows for the members being assigned to a shift, keyed by profile id.
 *
 * Event-tagged shift: only the event's participants appear, under the same rule as self-signup
 * (`signUpMemberForShift`: confirmed and not `not_attending`), with the participation's dates.
 * Untagged shift: `member_camp_years` rows for the shift's own `year` (not its date's year);
 * a member without one is simply absent.
 */
async function loadTravelWindows(
  tx: Tx,
  orgId: string,
  shift: { eventId: string | null; year: number },
  ids: string[],
): Promise<Map<string, TravelWindow>> {
  if (shift.eventId) {
    const rows = await tx
      .select({
        userId: eventParticipations.profileId,
        status: eventParticipations.status,
        attendanceResponse: eventParticipations.attendanceResponse,
        arrivalDate: eventParticipations.arrivalDate,
        departureDate: eventParticipations.departureDate,
      })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, shift.eventId),
          inArray(eventParticipations.profileId, ids),
        ),
      );
    return new Map(
      rows
        .filter((row) => row.status === "confirmed" && row.attendanceResponse !== "not_attending")
        .map((row) => [row.userId, row]),
    );
  }
  const rows = await tx
    .select()
    .from(memberCampYears)
    .where(
      and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, shift.year), inArray(memberCampYears.userId, ids)),
    );
  return new Map(rows.map((row) => [row.userId, row]));
}

/**
 * Shelters in the shift's scope (ADR-132): the event's shelters, or the year's untagged ones.
 * Mirrors the planner's `shelterScopeWhere`.
 */
function shelterScopeWhere(orgId: string, scope: ShiftScope): SQL {
  const scoped = scope.eventId
    ? eq(shelters.eventId, scope.eventId)
    : and(eq(shelters.year, scope.year), isNull(shelters.eventId));
  return and(eq(shelters.orgId, orgId), scoped) as SQL;
}

/**
 * Profile ids the operation targets: the member, or the shelter's active occupants.
 *
 * A shelter outside the shift's scope is not found, and only assignments in that scope count:
 * the event's rows for an event-tagged shift, untagged rows for an annual one.
 */
async function targetMemberIds(
  tx: Tx,
  orgId: string,
  scope: ShiftScope,
  operation: Exclude<ShiftAdminWorkflow, { action: "publish" }>,
): Promise<string[]> {
  if (operation.action === "assign_member") {
    const member = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, operation.memberId), eq(profiles.orgId, orgId)),
    });
    if (!member) throw new ShiftAdminOperationError("not_found", "Member not found");
    return [member.id];
  }
  const shelter = await tx.query.shelters.findFirst({
    where: and(eq(shelters.id, operation.shelterId), shelterScopeWhere(orgId, scope)),
  });
  if (!shelter) throw new ShiftAdminOperationError("not_found", "Shelter not found");
  const occupants = await tx
    .select({ id: profiles.id })
    .from(shelterAssignments)
    .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.shelterId, shelter.id),
        eq(shelterAssignments.orgId, orgId),
        scope.eventId ? eq(shelterAssignments.eventId, scope.eventId) : isNull(shelterAssignments.eventId),
        eq(profiles.status, "active"),
      ),
    );
  const ids = [...new Set(occupants.map((row) => row.id))];
  if (!ids.length) throw new ShiftAdminOperationError("validation", "No active members in this shelter");
  return ids;
}

/**
 * Members who may take the shift. On an event-tagged shift a non-participant is skipped (a
 * shelter assignment) or rejected with `not_participant` (a single member); the participation
 * FK would otherwise fail the insert. Unless forced, each remaining member's travel window
 * must cover the shift date.
 */
async function eligibleMemberIds(
  tx: Tx,
  orgId: string,
  shift: { eventId: string | null; shiftDate: string; year: number },
  ids: string[],
  operation: Exclude<ShiftAdminWorkflow, { action: "publish" }>,
): Promise<string[]> {
  const needsTravel = Boolean(shift.eventId) || !operation.forceAssign;
  const windows = needsTravel ? await loadTravelWindows(tx, orgId, shift, ids) : new Map<string, TravelWindow>();
  const eligible = shift.eventId ? ids.filter((id) => windows.has(id)) : ids;
  if (operation.action === "assign_member" && !eligible.length)
    throw new ShiftAdminOperationError("not_participant", "Member is not a participant of this shift's event");
  if (operation.forceAssign) return eligible;
  for (const id of eligible) {
    const travel = windows.get(id);
    // Legacy individual assignment accepts missing camp-year rows; groups treat missing dates as unavailable.
    if (!travel && operation.action === "assign_member") continue;
    const valid = validateShiftAssignment(shift.shiftDate, {
      arrival_date: travel?.arrivalDate ?? null,
      departure_date: travel?.departureDate ?? null,
    });
    if (!valid.valid)
      throw new ShiftAdminOperationError("validation", valid.error || "Member unavailable for this date");
  }
  return eligible;
}

/** Insert confirmed assignments for the eligible members inside the caller's transaction. */
async function assignWithinTransaction(
  tx: Tx,
  orgId: string,
  actorProfileId: string,
  operation: Exclude<ShiftAdminWorkflow, { action: "publish" }>,
) {
  const shift = await tx.query.shifts.findFirst({
    where: and(eq(shifts.id, operation.shiftId), eq(shifts.orgId, orgId)),
  });
  if (!shift) throw new ShiftAdminOperationError("not_found", "Shift not found");
  // The shift's own year, not its date's: notifyAssignments filters on `shifts.year`.
  const scope: ShiftScope = { year: shift.year, eventId: shift.eventId ?? undefined };
  const ids = await targetMemberIds(tx, orgId, scope, operation);
  // Global lock order (playa-0i3qp.5): the members' participation rows FOR SHARE, then the shift.
  // The eligibility read below then sees statuses no concurrent leave can change before the insert.
  const locked = await lockShiftForSignup(tx, orgId, shift.id, ids, {
    actorProfileIds: [actorProfileId],
  });
  if (!locked) throw new ShiftAdminOperationError("not_found", "Shift not found");
  const eligible = await eligibleMemberIds(tx, orgId, shift, ids, operation);
  if (!eligible.length) return { scope, ids: [] as string[], skippedCount: ids.length };
  const rows = await tx
    .insert(shiftSignups)
    .values(
      eligible.map((userId) => ({
        orgId,
        shiftId: shift.id,
        userId,
        signedUpByUserId: actorProfileId,
        status: "confirmed",
        forceAssigned: operation.forceAssign ?? false,
      })),
    )
    .onConflictDoNothing({ target: [shiftSignups.shiftId, shiftSignups.userId] })
    .returning({ userId: shiftSignups.userId });
  if (operation.action === "assign_member" && !rows.length)
    throw new ShiftAdminOperationError("conflict", "Member is already assigned to this shift");
  if (rows.length)
    await logShiftOverAssign(tx, { orgId, shiftId: shift.id, maxSlots: locked.shift.max_slots, actorProfileId });
  return { scope, ids: rows.map((row) => row.userId), skippedCount: ids.length - rows.length };
}

/**
 * Administrative assignment intentionally permits over-capacity; self-signup retains its waitlist contract.
 *
 * `publish` notifies and publishes one scope (ADR-132): pass the resolved `scope`. Without one the
 * configured active camp year's annual calendar is used, for callers that predate event scope.
 * Assignment takes its scope from the shift's own `event_id`.
 */
export async function runShiftAdminWorkflow(
  orgId: string,
  actorProfileId: string,
  operation: ShiftAdminWorkflow,
  scope?: ShiftScope,
): Promise<ShiftAdminWorkflowResult> {
  if (operation.action === "publish")
    return notifyAssignments(orgId, scope ?? (await activeYearScope(orgId)), undefined, undefined, true);
  let committed: Awaited<ReturnType<typeof assignWithinTransaction>>;
  try {
    committed = await dbAdmin.transaction((tx) => assignWithinTransaction(tx, orgId, actorProfileId, operation));
  } catch (error) {
    // A participation removed between the check and the insert still lands as 403, not 500.
    if (isNotParticipantError(error))
      throw new ShiftAdminOperationError("not_participant", "Member is not a participant of this shift's event");
    throw error;
  }
  if (committed.ids.length) {
    try {
      await notifyAssignments(orgId, committed.scope, operation.shiftId, committed.ids);
    } catch (error) {
      logError(error, { action: "shiftAssignments.notify", extra: { orgId, shiftId: operation.shiftId } });
    }
  }
  return { assignedCount: committed.ids.length, skippedCount: committed.skippedCount };
}
