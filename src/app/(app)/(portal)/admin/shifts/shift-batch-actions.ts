"use server";

import { format, parseISO } from "date-fns";
import { and, eq, inArray } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { profiles, shiftSignups, shifts, shiftTypes } from "@/lib/drizzle/schema/schema";
import { ValidationError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { pushNoop, sendPush } from "@/lib/notifications/push";

/**
 * Clear all shifts for a specific date.
 */
export async function clearShiftsForDate(date: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      const dateShifts = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.shiftDate, date), eq(shifts.year, year), eq(shifts.orgId, orgId)));

      if (dateShifts.length === 0) {
        return { deletedCount: 0 };
      }

      const shiftIds = dateShifts.map((s) => s.id);

      // Delete signups first to prevent orphaned data, then shifts
      await db.delete(shiftSignups).where(and(inArray(shiftSignups.shiftId, shiftIds), eq(shiftSignups.orgId, orgId)));
      await db.delete(shifts).where(and(inArray(shifts.id, shiftIds), eq(shifts.orgId, orgId)));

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
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      const sourceShifts = await db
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
        year,
        orgId,
      }));

      await db.insert(shifts).values(newShifts);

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
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      const rows = await db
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

      // Group shifts by member for per-member push notifications
      const memberShifts: Map<
        string,
        {
          email: string;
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
      > = new Map();

      for (const row of rows) {
        if (!row.profileEmail) continue;

        const existing = memberShifts.get(row.signupUserId);
        const shiftInfo = {
          shiftId: row.shiftId,
          shiftType: row.shiftTypeName || "Unknown",
          shiftDate: format(parseISO(row.shiftDate), "EEEE, MMMM d"),
          rawDate: row.shiftDate,
          startTime: row.startTime?.slice(0, 5) || "09:00",
          endTime: row.endTime?.slice(0, 5) || "12:00",
          role: row.signupRole || undefined,
        };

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

      if (memberShifts.size === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      // Only mark shifts that have confirmed signups as published
      const publishedShiftIds = [...new Set(rows.map((r) => r.shiftId))];
      await db
        .update(shifts)
        .set({ isPublished: true })
        .where(and(inArray(shifts.id, publishedShiftIds), eq(shifts.orgId, orgId)));

      // Batch all member IDs into a single push notification
      const allUserIds = [...memberShifts.values()].map((m) => m.userId);
      sendPush({
        userIds: allUserIds,
        title: "Shift Assignments Published",
        body: "Your shift assignments are available",
        category: "shift_assignment_notification",
      }).catch(pushNoop);

      return {
        totalMembers: memberShifts.size,
      };
    },
    { action: "publishShiftAssignments" },
  );
}
