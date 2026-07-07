"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { format, parseISO } from "date-fns";
import { and, eq, inArray } from "drizzle-orm";

interface MemberShiftEntry {
  email: string | null;
  name: string;
  userId: string;
  shifts: Array<{
    shiftId: string;
    shiftType: string;
    shiftDate: string;
    rawDate: string;
    startTime: string;
    endTime: string;
    role?: string;
  }>;
}

function groupRowsByMember(
  rows: Array<{
    shiftId: string;
    shiftDate: string;
    startTime: string | null;
    endTime: string | null;
    shiftTypeName: string | null;
    signupUserId: string;
    signupRole: string | null;
    profileName: string | null;
    profileEmail: string | null;
  }>,
): Map<string, MemberShiftEntry> {
  const memberShifts = new Map<string, MemberShiftEntry>();

  for (const row of rows) {
    const shiftInfo = {
      shiftId: row.shiftId,
      shiftType: row.shiftTypeName || "Unknown",
      shiftDate: format(parseISO(row.shiftDate), "EEEE, MMMM d"),
      rawDate: row.shiftDate,
      startTime: row.startTime?.slice(0, 5) || "09:00",
      endTime: row.endTime?.slice(0, 5) || "12:00",
      role: row.signupRole || undefined,
    };

    const existing = memberShifts.get(row.signupUserId);
    if (existing) {
      existing.shifts.push(shiftInfo);
    } else {
      memberShifts.set(row.signupUserId, {
        email: row.profileEmail,
        name: row.profileName || "Camper",
        userId: row.signupUserId,
        shifts: [shiftInfo],
      });
    }
  }

  return memberShifts;
}

/**
 * Clear all shifts for a specific date.
 */
export async function clearShiftsForDate(date: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const year = Number(date.slice(0, 4));

      const dateShifts = await dbAdmin
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.shiftDate, date), eq(shifts.year, year), eq(shifts.orgId, orgId)));

      if (dateShifts.length === 0) {
        return { deletedCount: 0 };
      }

      const shiftIds = dateShifts.map((s) => s.id);

      // Delete signups first to prevent orphaned data, then shifts
      await dbAdmin
        .delete(shiftSignups)
        .where(and(inArray(shiftSignups.shiftId, shiftIds), eq(shiftSignups.orgId, orgId)));
      await dbAdmin.delete(shifts).where(and(inArray(shifts.id, shiftIds), eq(shifts.orgId, orgId)));

      invalidate.adminShifts();
      return { deletedCount: shiftIds.length };
    },
    { action: "clearShiftsForDate" },
  );
}

/**
 * Copy all shifts from one date to another.
 */
export async function copyShiftDay(sourceDate: string, targetDate: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const year = Number(sourceDate.slice(0, 4));
      const targetYear = Number(targetDate.slice(0, 4));

      const sourceShifts = await dbAdmin
        .select({
          shiftTypeId: shifts.shiftTypeId,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          maxSlots: shifts.maxSlots,
          notes: shifts.notes,
        })
        .from(shifts)
        .where(and(eq(shifts.shiftDate, sourceDate), eq(shifts.year, year), eq(shifts.orgId, orgId)));

      if (sourceShifts.length === 0) {
        throw new ValidationError("No shifts found on source date");
      }

      const newShifts = sourceShifts.map((s) => ({
        shiftTypeId: s.shiftTypeId,
        shiftDate: targetDate,
        startTime: s.startTime,
        endTime: s.endTime,
        maxSlots: s.maxSlots,
        notes: s.notes,
        year: targetYear,
        orgId,
      }));

      await dbAdmin.insert(shifts).values(newShifts);

      invalidate.adminShifts();
      return { copiedCount: newShifts.length };
    },
    { action: "copyShiftDay" },
  );
}

/**
 * Publish shift assignments by sending push notifications to all members with confirmed signups.
 * Shift assignment emails are handled by a third-party service.
 */
export async function publishShiftAssignments() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        throw new ValidationError("No active camp year");
      }
      const year = activeYear.year;

      const rows = await dbAdmin
        .select({
          shiftId: shifts.id,
          shiftDate: shifts.shiftDate,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          shiftTypeName: shiftTypes.name,
          signupUserId: shiftSignups.userId,
          signupRole: shiftSignups.role,
          profileName: profiles.name,
          profileEmail: profiles.email,
        })
        .from(shifts)
        .innerJoin(shiftTypes, eq(shiftTypes.id, shifts.shiftTypeId))
        .innerJoin(shiftSignups, eq(shiftSignups.shiftId, shifts.id))
        .innerJoin(profiles, eq(profiles.id, shiftSignups.userId))
        .where(and(eq(shifts.year, year), eq(shifts.orgId, orgId), eq(shiftSignups.status, "confirmed")));

      if (rows.length === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      const memberShifts = groupRowsByMember(rows);

      if (memberShifts.size === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      // Only mark shifts that have confirmed signups as published
      const publishedShiftIds = [...new Set(rows.map((r) => r.shiftId))];
      await dbAdmin
        .update(shifts)
        .set({ isPublished: true })
        .where(and(inArray(shifts.id, publishedShiftIds), eq(shifts.orgId, orgId)));

      // Batch all member IDs into a single push notification
      const allUserIds = [...memberShifts.values()].map((m) => m.userId);
      sendPush({
        userIds: allUserIds,
        orgId,
        title: "Shift Assignments Published",
        body: "Your shift assignments are available",
        category: "shift_assignment_notification",
      }).catch(pushNoop);

      return {
        totalMembers: memberShifts.size,
        notificationsSent: memberShifts.size,
        notificationsFailed: 0,
      };
    },
    { action: "publishShiftAssignments" },
  );
}
