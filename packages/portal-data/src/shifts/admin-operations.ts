import { lockShiftRows, removeShiftSignupAsAdmin, ShiftCapacityBelowSignupsError, updateShift } from "@playa-os/db";
import { type DbSchema, dbAdmin } from "@playa-os/db/client";
import { shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { resolveEventScope } from "../org/event-scope";
import { eventWindowMessage, firstDateOutsideEventWindow, loadEventShiftWindow } from "./event-window";
import { type ShiftScope, shiftScopeWhere } from "./scope";

export type ShiftAdminOperation =
  | { action: "create_type"; name: string; description?: string; durationHours: number }
  | { action: "update_type"; id: string; name?: string; description?: string; durationHours?: number }
  | { action: "delete_type"; id: string }
  | {
      action: "create_shift";
      shiftTypeId: string;
      shiftDate: string;
      startTime: string;
      endTime: string;
      maxSlots: number;
      notes?: string;
    }
  | { action: "update_shift"; id: string; maxSlots?: number; notes?: string; startTime?: string; endTime?: string }
  | { action: "delete_shift"; id: string }
  | {
      action: "bulk_create";
      shiftTypeId: string;
      dates: string[];
      startTime: string;
      endTime: string;
      maxSlots: number;
    }
  | { action: "clear_day"; date: string }
  | { action: "copy_day"; sourceDate: string; targetDate: string; publish?: boolean }
  | { action: "remove_signup"; id: string }
  | { action: "signup_role"; id: string; role: string };

export interface ShiftAdminOperationResult {
  id?: string;
  createdCount?: number;
  deletedCount?: number;
  copiedCount?: number;
  skippedCount?: number;
}
export class ShiftAdminOperationError extends Error {
  constructor(
    public code: "not_found" | "conflict" | "validation" | "not_participant",
    message: string,
  ) {
    super(message);
  }
}

/** The year a shift date belongs to; data, never the server clock. */
const dateYear = (date: string) => Number(date.slice(0, 4));

type WindowDb = Pick<PostgresJsDatabase<DbSchema>, "select" | "execute">;

/**
 * Reject a date outside the scope before any write (ADR-132). An event with dates is bounded by
 * its operational window (main dates plus phases, ADR-128, playa-0i3qp.5), not by its camp year:
 * an event mapped to 2026 that starts in 2027 takes its 2027 dates (playa-0i3qp.11.107). An
 * undated event has no window and keeps its scope year, as the annual calendar does. Without a
 * scope the legacy behaviour stands: each row takes its own date's year.
 */
async function assertDatesInScope(
  db: WindowDb,
  orgId: string,
  dates: string[],
  scope: ShiftScope | undefined,
): Promise<void> {
  if (!scope) return;
  const window = scope.eventId ? await loadEventShiftWindow(db, orgId, scope.eventId) : null;
  if (window) {
    const outside = firstDateOutsideEventWindow(dates, window);
    if (outside !== undefined) throw new ShiftAdminOperationError("validation", eventWindowMessage(outside, window));
    return;
  }
  const outside = dates.find((date) => dateYear(date) !== scope.year);
  if (outside === undefined) return;
  const target = scope.eventId ? `this event's year (${scope.year})` : `year ${scope.year}`;
  throw new ShiftAdminOperationError("validation", `Shift date ${outside} is outside ${target}`);
}

/**
 * Whether a copy's source date falls in the target scope: its event window, else its year. Inside
 * the copy transaction this takes the window's event lock, so the answer holds until commit.
 */
async function sourceInTargetScope(
  db: WindowDb,
  orgId: string,
  sourceDate: string,
  scope: ShiftScope,
): Promise<boolean> {
  const window = scope.eventId ? await loadEventShiftWindow(db, orgId, scope.eventId) : null;
  if (window) return firstDateOutsideEventWindow([sourceDate], window) === undefined;
  return dateYear(sourceDate) === scope.year;
}

/** Event tag for rows a scoped write inserts; an unscoped (legacy) write sets none. */
const scopeTag = (scope: ShiftScope | undefined) => (scope ? { eventId: scope.eventId ?? null } : {});

/** Optional scope condition for day-level reads; absent scope keeps the org-wide legacy read. */
const scopeWhere = (scope: ShiftScope | undefined): SQL | undefined => (scope ? shiftScopeWhere(scope) : undefined);

/** Re-check a locked row against the scope, so a row re-tagged between read and lock is left alone. */
function lockedInScope(row: { event_id: string | null; year: number }, scope: ShiftScope | undefined): boolean {
  if (!scope) return true;
  if (scope.eventId) return row.event_id === scope.eventId;
  return row.event_id === null && row.year === scope.year;
}

/** A `copy_day` source scope, and whether it was the target scope when resolved. */
interface CopySource {
  scope: ShiftScope;
  inTarget: boolean;
}

/** The source date moved across the target event's window between resolution and the copy. */
class CopySourceScopeChanged extends Error {}

/** One fresh resolution is retried when the event's dates move during a copy. */
const COPY_SCOPE_ATTEMPTS = 2;

/**
 * The scope a `copy_day` reads its source day from (ADR-132).
 *
 * In the target scope (the target event's window, else its year): the target scope. Otherwise
 * (copying last year's layout): the source date's year resolved like any year-only request, so
 * its single event or, with none, its annual calendar. Several events in the source year are
 * refused rather than mixed. Without a target scope the legacy org-wide read stands.
 */
async function copySourceScope(
  orgId: string,
  sourceDate: string,
  scope: ShiftScope | undefined,
): Promise<CopySource | undefined> {
  if (!scope) return undefined;
  if (await sourceInTargetScope(dbAdmin, orgId, sourceDate, scope)) return { scope, inTarget: true };
  const year = dateYear(sourceDate);
  const resolution = await resolveEventScope({ orgId, year });
  if (resolution.status === "event") return { scope: { year, eventId: resolution.event.id }, inTarget: false };
  if (resolution.status === "annual") return { scope: { year }, inTarget: false };
  if (resolution.status === "event_required") {
    const slugs = resolution.candidates.map((event) => event.slug).join(", ");
    throw new ShiftAdminOperationError(
      "validation",
      `Source date ${sourceDate} matches several events in ${year} (${slugs}); copy from a date in one event`,
    );
  }
  throw new ShiftAdminOperationError("validation", `Source date ${sourceDate} is not in a valid camp year`);
}

/**
 * Administrative planner writes are atomic, with tenant checks inside the same transaction.
 *
 * `scope` (ADR-132) confines the date-keyed actions (`create_shift`, `bulk_create`, `clear_day`,
 * `copy_day`) to one event or to the annual calendar: inserts carry the event tag, dates must
 * fall in the event's window (an undated event or the annual calendar: the scope year), and day reads see only that scope's shifts. Without it the legacy
 * org-wide behaviour stands (the portal batch actions still call it that way). Id-keyed actions
 * ignore it; the row's own `event_id` already scopes them.
 */
export async function runShiftAdminOperation(
  orgId: string,
  operation: ShiftAdminOperation,
  scope?: ShiftScope,
): Promise<ShiftAdminOperationResult> {
  for (let attempt = 1; ; attempt += 1) {
    // Resolved before the transaction opens: resolveEventScope reads through the shared pool, so
    // calling it inside the transaction would hold one connection while waiting for another. The
    // copy re-checks the classification under the window lock and retries on a change.
    const copySource =
      operation.action === "copy_day" ? await copySourceScope(orgId, operation.sourceDate, scope) : undefined;
    try {
      return await runInTransaction(orgId, operation, scope, copySource);
    } catch (error) {
      if (!(error instanceof CopySourceScopeChanged)) throw error;
      if (attempt >= COPY_SCOPE_ATTEMPTS) {
        throw new ShiftAdminOperationError("conflict", "The event's dates changed during the copy. Try again.");
      }
    }
  }
}

function runInTransaction(
  orgId: string,
  operation: ShiftAdminOperation,
  scope: ShiftScope | undefined,
  copySource: CopySource | undefined,
): Promise<ShiftAdminOperationResult> {
  return dbAdmin.transaction(async (tx) => {
    if (operation.action === "create_type") {
      const [row] = await tx
        .insert(shiftTypes)
        .values({
          orgId,
          name: operation.name,
          description: operation.description,
          durationHours: String(operation.durationHours),
        })
        .returning({ id: shiftTypes.id });
      return { id: row.id };
    }
    if (operation.action === "update_type" || operation.action === "delete_type") {
      const type = await tx.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, operation.id), eq(shiftTypes.orgId, orgId)),
      });
      if (!type) throw new ShiftAdminOperationError("not_found", "Shift type not found");
      if (operation.action === "update_type") {
        const { action: _action, id: _id, durationHours, ...fields } = operation;
        await tx
          .update(shiftTypes)
          .set({ ...fields, ...(durationHours === undefined ? {} : { durationHours: String(durationHours) }) })
          .where(and(eq(shiftTypes.id, operation.id), eq(shiftTypes.orgId, orgId)));
      } else {
        const [usage] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(shifts)
          .where(and(eq(shifts.shiftTypeId, operation.id), eq(shifts.orgId, orgId)));
        if (usage.count > 0)
          throw new ShiftAdminOperationError(
            "conflict",
            `Cannot delete: ${usage.count} shift(s) use this type. Delete those shifts first.`,
          );
        await tx.delete(shiftTypes).where(and(eq(shiftTypes.id, operation.id), eq(shiftTypes.orgId, orgId)));
      }
      return { id: operation.id };
    }
    if (operation.action === "create_shift" || operation.action === "bulk_create") {
      const type = await tx.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, operation.shiftTypeId), eq(shiftTypes.orgId, orgId)),
      });
      if (!type) throw new ShiftAdminOperationError("not_found", "Shift type not found");
      if (operation.endTime <= operation.startTime)
        throw new ShiftAdminOperationError("validation", "End time must be after start time");
      const dates = operation.action === "create_shift" ? [operation.shiftDate] : operation.dates;
      await assertDatesInScope(tx, orgId, dates, scope);
      const rows = await tx
        .insert(shifts)
        .values(
          dates.map((date) => ({
            orgId,
            shiftTypeId: operation.shiftTypeId,
            shiftDate: date,
            year: dateYear(date),
            ...scopeTag(scope),
            startTime: operation.startTime,
            endTime: operation.endTime,
            maxSlots: operation.maxSlots,
            ...(operation.action === "create_shift" ? { notes: operation.notes } : {}),
          })),
        )
        .returning({ id: shifts.id });
      return { ...(rows.length === 1 ? { id: rows[0].id } : {}), createdCount: rows.length };
    }
    if (operation.action === "update_shift") {
      if (!(await lockShiftRows(tx, orgId, [operation.id])).length)
        throw new ShiftAdminOperationError("not_found", "Shift not found");
      const shift = await tx.query.shifts.findFirst({
        where: and(eq(shifts.id, operation.id), eq(shifts.orgId, orgId)),
      });
      if (!shift) throw new ShiftAdminOperationError("not_found", "Shift not found");
      const start = operation.startTime ?? shift.startTime;
      const end = operation.endTime ?? shift.endTime;
      if (start && end && end <= start)
        throw new ShiftAdminOperationError("validation", "End time must be after start time");
      const { action: _action, id: _id, ...fields } = operation;
      const updated = await updateShift(operation.id, orgId, fields, tx).catch((error: unknown) => {
        if (error instanceof ShiftCapacityBelowSignupsError)
          throw new ShiftAdminOperationError("validation", error.message);
        throw error;
      });
      if (!updated) throw new ShiftAdminOperationError("not_found", "Shift not found");
      return { id: operation.id };
    }
    if (operation.action === "delete_shift" || operation.action === "clear_day") {
      // A day outside the scope (its event window, else its year) can hold none of its shifts:
      // 400, like create and copy, rather than a misleading 200 with deletedCount 0 (ADR-132).
      if (operation.action === "clear_day") await assertDatesInScope(tx, orgId, [operation.date], scope);
      const rows = await tx
        .select({ id: shifts.id })
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            operation.action === "delete_shift"
              ? eq(shifts.id, operation.id)
              : and(eq(shifts.shiftDate, operation.date), scopeWhere(scope)),
          ),
        );
      if (!rows.length) {
        if (operation.action === "delete_shift") throw new ShiftAdminOperationError("not_found", "Shift not found");
        return { deletedCount: 0 };
      }
      const locked = await lockShiftRows(
        tx,
        orgId,
        rows.map((row) => row.id),
      );
      const ids = locked
        .filter(
          (row) =>
            operation.action === "delete_shift" || (row.shift_date === operation.date && lockedInScope(row, scope)),
        )
        .map((row) => row.id);
      if (!ids.length) {
        if (operation.action === "delete_shift") throw new ShiftAdminOperationError("not_found", "Shift not found");
        return { deletedCount: 0 };
      }
      await tx.delete(shiftSignups).where(and(eq(shiftSignups.orgId, orgId), inArray(shiftSignups.shiftId, ids)));
      await tx.delete(shifts).where(and(eq(shifts.orgId, orgId), inArray(shifts.id, ids)));
      return { deletedCount: ids.length };
    }
    if (operation.action === "copy_day") {
      await assertDatesInScope(tx, orgId, [operation.targetDate], scope);
      // Re-classified under the window lock just taken: a concurrent date edit since the
      // resolution above would read the wrong source day (#2487 review).
      if (
        scope &&
        copySource &&
        (await sourceInTargetScope(tx, orgId, operation.sourceDate, scope)) !== copySource.inTarget
      ) {
        throw new CopySourceScopeChanged();
      }
      const sourceScope = copySource?.scope;
      // Serialize copies into the same target day so a retry or double-click cannot duplicate shifts.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${orgId}:shifts-copy:${operation.targetDate}`}))`);
      const rows = await tx
        .select()
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            eq(shifts.shiftDate, operation.sourceDate),
            // The source day may sit in an earlier year (copying last year's layout); its own
            // year's scope applies, while copies still land in the target scope below.
            scopeWhere(sourceScope),
          ),
        );
      if (!rows.length) throw new ShiftAdminOperationError("validation", "No shifts found on source date");
      const existing = await tx
        .select({ shiftTypeId: shifts.shiftTypeId, startTime: shifts.startTime, endTime: shifts.endTime })
        .from(shifts)
        .where(and(eq(shifts.orgId, orgId), eq(shifts.shiftDate, operation.targetDate), scopeWhere(scope)));
      const slotKey = (row: { shiftTypeId: string; startTime: string | null; endTime: string | null }) =>
        `${row.shiftTypeId}|${row.startTime}|${row.endTime}`;
      const taken = new Set(existing.map(slotKey));
      const missing = rows.filter((row) => {
        const key = slotKey(row);
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      });
      if (!missing.length) return { copiedCount: 0, skippedCount: rows.length };
      await tx.insert(shifts).values(
        missing.map((row) => ({
          orgId,
          shiftTypeId: row.shiftTypeId,
          shiftDate: operation.targetDate,
          year: dateYear(operation.targetDate),
          ...scopeTag(scope),
          startTime: row.startTime,
          endTime: row.endTime,
          maxSlots: row.maxSlots,
          notes: row.notes,
          isPublished: operation.publish ?? false,
        })),
      );
      return { copiedCount: missing.length, skippedCount: rows.length - missing.length };
    }
    if (operation.action === "remove_signup") {
      if (!(await removeShiftSignupAsAdmin(operation.id, orgId, tx)))
        throw new ShiftAdminOperationError("not_found", "Shift signup not found");
      return { id: operation.id };
    }
    const signup = await tx.query.shiftSignups.findFirst({
      where: and(eq(shiftSignups.id, operation.id), eq(shiftSignups.orgId, orgId)),
    });
    if (!signup || !(await lockShiftRows(tx, orgId, [signup.shiftId])).length)
      throw new ShiftAdminOperationError("not_found", "Shift signup not found");
    const changed = await tx
      .update(shiftSignups)
      .set({ role: operation.role })
      .where(
        and(eq(shiftSignups.id, operation.id), eq(shiftSignups.orgId, orgId), eq(shiftSignups.shiftId, signup.shiftId)),
      )
      .returning({ id: shiftSignups.id });
    if (!changed.length) throw new ShiftAdminOperationError("not_found", "Shift signup not found");
    return { id: operation.id };
  });
}
