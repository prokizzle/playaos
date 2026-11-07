"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import {
  runShiftAdminOperation,
  type ShiftAdminOperation,
  ShiftAdminOperationError,
  type ShiftAdminOperationResult,
} from "@playa-os/portal-data/shifts/admin-operations";
import { type ShiftScope, shiftScopeWhere } from "@playa-os/portal-data/shifts/scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { format, parseISO } from "date-fns";
import { and, eq } from "drizzle-orm";

import { requireShiftScope } from "./shift-scope";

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

/** Run a day-level operation in the rendered scope; a scope validation failure is a 400. */
async function runScopedDayOperation(
  orgId: string,
  operation: ShiftAdminOperation,
  scope: ShiftScope,
): Promise<ShiftAdminOperationResult> {
  try {
    return await runShiftAdminOperation(orgId, operation, scope);
  } catch (error) {
    if (error instanceof ShiftAdminOperationError && error.code === "validation") {
      throw new ValidationError(error.message);
    }
    throw error;
  }
}

/**
 * Clear the rendered scope's shifts on a date: that event's, or the year's untagged ones.
 */
export async function clearShiftsForDate(scopeToken: string, date: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShiftScope(scopeToken);
      const result = await runScopedDayOperation(orgId, { action: "clear_day", date }, scope);
      const deletedCount = result.deletedCount ?? 0;
      if (deletedCount) invalidate.adminShifts();
      return { deletedCount };
    },
    { action: "clearShiftsForDate" },
  );
}

/**
 * Copy a day's shifts to another date in the rendered scope. Copies take the scope's event and
 * year; the target date must fall in that year.
 */
export async function copyShiftDay(scopeToken: string, sourceDate: string, targetDate: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShiftScope(scopeToken);
      const result = await runScopedDayOperation(
        orgId,
        { action: "copy_day", sourceDate, targetDate, publish: true },
        scope,
      );
      invalidate.adminShifts();
      return { copiedCount: result.copiedCount ?? 0, skippedCount: result.skippedCount ?? 0 };
    },
    { action: "copyShiftDay" },
  );
}

/**
 * Notify members with confirmed assignments in the rendered scope that their shifts are
 * scheduled (push). Another event's assignees are never notified. Shifts are visible to members
 * as soon as they're created — this only sends the notification.
 */
export async function notifyAssignedMembers(scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShiftScope(scopeToken);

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
        .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
        .innerJoin(shiftSignups, and(eq(shiftSignups.shiftId, shifts.id), eq(shiftSignups.orgId, orgId)))
        .innerJoin(profiles, and(eq(profiles.id, shiftSignups.userId), eq(profiles.orgId, orgId)))
        .where(and(shiftScopeWhere(scope), eq(shifts.orgId, orgId), eq(shiftSignups.status, "confirmed")));

      if (rows.length === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      const memberShifts = groupRowsByMember(rows);

      if (memberShifts.size === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      // Batch all member IDs into a single push notification
      const allUserIds = [...memberShifts.values()].map((m) => m.userId);
      sendPush({
        userIds: allUserIds,
        orgId,
        title: "Your shift assignments",
        body: "Your scheduled shifts are ready to view",
        category: "shift_assignment_notification",
      }).catch(pushNoop);

      return {
        totalMembers: memberShifts.size,
        notificationsSent: memberShifts.size,
        notificationsFailed: 0,
      };
    },
    { action: "notifyAssignedMembers" },
  );
}
