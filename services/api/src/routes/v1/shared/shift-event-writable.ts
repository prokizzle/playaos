/**
 * Archived-event checks for the id-keyed shift planner and workflow actions (ADR-128/132). The
 * action names a shift or signup by id, so no scope resolver ran: load the row's event and refuse
 * an archived one with 403 EVENT_READ_ONLY. A missing row falls through to the writer's own 404.
 *
 * Both run on `dbAdmin` before the domain writer opens its transaction, so they are pre-checks.
 */

import { dbAdmin } from "@playa-os/db/client";

import { assertRowEventWritable } from "../../../lib/event-writable";

/** Refuse a write to a shift whose event is archived. An annual (untagged) shift passes. */
export async function assertShiftEventWritable(orgId: string, shiftId: string): Promise<void> {
  const shift = await dbAdmin.query.shifts.findFirst({
    columns: { eventId: true },
    where: (row, { and, eq }) => and(eq(row.orgId, orgId), eq(row.id, shiftId)),
  });
  if (shift) await assertRowEventWritable(dbAdmin, orgId, shift.eventId);
}

/** Refuse a write to a signup whose shift's event is archived; the shift's own `event_id` decides. */
export async function assertSignupEventWritable(orgId: string, signupId: string): Promise<void> {
  const signup = await dbAdmin.query.shiftSignups.findFirst({
    columns: { shiftId: true },
    where: (row, { and, eq }) => and(eq(row.orgId, orgId), eq(row.id, signupId)),
  });
  if (signup) await assertShiftEventWritable(orgId, signup.shiftId);
}
