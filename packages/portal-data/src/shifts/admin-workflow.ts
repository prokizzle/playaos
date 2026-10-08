import { dbAdmin } from "@playa-os/db/client";
import {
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
import { and, eq, inArray } from "drizzle-orm";

import { generateICS } from "../calendar/ical";
import { sendBulkEmails } from "../email/client";
import { getEmailSendProps } from "../email/email-content";
import { ShiftAssignmentNotificationEmail } from "../email/templates/shift-assignment-notification";
import { sendPush } from "../notifications/push";
import { getActiveYear } from "../queries/active-year";
import { ShiftAdminOperationError } from "./admin-operations";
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

async function notifyAssignments(orgId: string, year: number, shiftId?: string, memberIds?: string[], publish = false) {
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
        eq(shifts.year, year),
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
  const emails = [];
  for (const [memberId, assignments] of groups) {
    const first = assignments[0];
    if (!first.email) continue;
    const firstName = first.name?.split(" ")[0] || "Camper";
    const portalUrl = `${origin}/member/shifts`;
    const { subject, baseContent, templateContent } = await getEmailSendProps(
      "shift_assignment_notification",
      { firstName, portalUrl },
      { orgId, defaultSubject: `Your Shift Assignments for ${year}` },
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
      .where(and(eq(shifts.orgId, orgId), eq(shifts.year, year)));
  let result = { succeeded: 0, failed: emails.length, total: emails.length };
  try {
    result = await sendBulkEmails(emails, "shift_assignment_notification", orgId);
  } catch (error) {
    logError(error, { action: "shiftAssignments.email", extra: { orgId, year } });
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

/** Administrative assignment intentionally permits over-capacity; self-signup retains its waitlist contract. */
export async function runShiftAdminWorkflow(
  orgId: string,
  actorProfileId: string,
  operation: ShiftAdminWorkflow,
): Promise<ShiftAdminWorkflowResult> {
  if (operation.action === "publish") {
    const active = await getActiveYear(orgId);
    if (!active) throw new ShiftAdminOperationError("conflict", "No active camp year");
    return notifyAssignments(orgId, active.year, undefined, undefined, true);
  }
  const committed = await dbAdmin.transaction(async (tx) => {
    const shift = await tx.query.shifts.findFirst({
      where: and(eq(shifts.id, operation.shiftId), eq(shifts.orgId, orgId)),
    });
    if (!shift) throw new ShiftAdminOperationError("not_found", "Shift not found");
    let ids: string[];
    if (operation.action === "assign_member") {
      const member = await tx.query.profiles.findFirst({
        where: and(eq(profiles.id, operation.memberId), eq(profiles.orgId, orgId)),
      });
      if (!member) throw new ShiftAdminOperationError("not_found", "Member not found");
      ids = [member.id];
    } else {
      const shelter = await tx.query.shelters.findFirst({
        where: and(eq(shelters.id, operation.shelterId), eq(shelters.orgId, orgId)),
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
            eq(profiles.status, "active"),
          ),
        );
      ids = [...new Set(occupants.map((row) => row.id))];
      if (!ids.length) throw new ShiftAdminOperationError("validation", "No active members in this shelter");
    }
    const year = Number(shift.shiftDate.slice(0, 4));
    if (!operation.forceAssign) {
      const dates = await tx
        .select()
        .from(memberCampYears)
        .where(
          and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), inArray(memberCampYears.userId, ids)),
        );
      for (const id of ids) {
        const travel = dates.find((row) => row.userId === id);
        // Legacy individual assignment accepts missing camp-year rows; groups treat missing dates as unavailable.
        if (!travel && operation.action === "assign_member") continue;
        const valid = validateShiftAssignment(shift.shiftDate, {
          arrival_date: travel?.arrivalDate ?? null,
          departure_date: travel?.departureDate ?? null,
        });
        if (!valid.valid)
          throw new ShiftAdminOperationError("validation", valid.error || "Member unavailable for this date");
      }
    }
    const rows = await tx
      .insert(shiftSignups)
      .values(
        ids.map((userId) => ({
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
    return { year, ids: rows.map((row) => row.userId), skippedCount: ids.length - rows.length };
  });
  if (committed.ids.length) {
    try {
      await notifyAssignments(orgId, committed.year, operation.shiftId, committed.ids);
    } catch (error) {
      logError(error, { action: "shiftAssignments.notify", extra: { orgId, shiftId: operation.shiftId } });
    }
  }
  return { assignedCount: committed.ids.length, skippedCount: committed.skippedCount };
}
