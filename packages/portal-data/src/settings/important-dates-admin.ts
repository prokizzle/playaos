import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { z } from "zod";

import { importantDatesScopeCondition } from "../dates/important-dates-scope";
import { linkYearDates } from "../dates/link-year-dates";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare, lockOrgYearOwnership } from "../participation/org-lock";
import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "./admin";

/**
 * Lock one important date for an update or delete, then refuse it when its event is archived
 * (ADR-132, playa-0i3qp.11.2.35). Held to commit so an archive of the event waits for this write.
 * `where` narrows the lookup (the portal's rendered scope); a miss returns undefined. An annual date
 * (no event) is always writable.
 *
 * Order: the event FOR SHARE, then the date row (event-row-lock-order.md). An event edit that moves
 * the start year holds the event FOR UPDATE and then links that year's NULL-event dates
 * (`linkYearDates`, playa-0i3qp.11.81), so locking the date row first would close a cycle
 * with it. The event is found by an unlocked read; if the locked row then names another event (the
 * link committed in between), that event is checked too. Taking it after the row cannot wait on a
 * link: the link touches only `event_id IS NULL` rows, and this row no longer is one.
 *
 * `scopeEventId` is the rendered event when the caller wrote through an event scope. That scope also
 * admits legacy dates with no `event_id` (camp-year provenance), so a NULL-event row checks and locks
 * the rendered event instead of passing as annual. Annual-scope callers omit it.
 */
export async function lockWritableImportantDate(
  tx: Tx,
  orgId: string,
  id: string,
  options: { lock: "no key update" | "update"; where?: SQL; scopeEventId?: string },
) {
  const where = and(eq(importantDates.orgId, orgId), eq(importantDates.id, id), options.where);
  const eventOf = (row: { eventId: string | null }) => row.eventId ?? options.scopeEventId ?? null;
  const [seen] = await tx.select({ eventId: importantDates.eventId }).from(importantDates).where(where).limit(1);
  if (!seen) return undefined;
  const checked = eventOf(seen);
  await assertEventWritable(tx, orgId, checked);
  const [row] = await tx
    .select({ id: importantDates.id, eventId: importantDates.eventId, isSystem: importantDates.isSystem })
    .from(importantDates)
    .where(where)
    .limit(1)
    .for(options.lock);
  if (!row) return undefined;
  if (eventOf(row) !== checked) await assertEventWritable(tx, orgId, eventOf(row));
  return row;
}
export const dateInputSchema = z
  .object({
    title: z.string().trim().min(1),
    description: z.string(),
    date: z.string().date(),
    endDate: z.string().date().nullable(),
    category: z.enum(["dues", "documents", "tickets", "event", "other", "system"]),
    notifyDaysBefore: z.array(z.number().int().nonnegative()),
  })
  .strict()
  .refine((value) => !value.endDate || value.endDate >= value.date, {
    message: "End date must not precede start date",
  });
export const dateOperationSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("create"),
      input: dateInputSchema,
      /** Canonical event the date belongs to (ADR-132). The caller checks it belongs to the org. */
      eventId: z.string().uuid().optional(),
    })
    .strict(),
  z.object({ action: z.literal("update"), id: z.string().uuid(), input: dateInputSchema }).strict(),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }).strict(),
]);
/**
 * Admin camp dates for a resolved scope (ADR-132): the shared `importantDatesScopeCondition`, the
 * rule the portal pages use, so REST and the portal list the same rows (playa-0i3qp.11.19). With
 * `eventId`, that event's dates plus legacy year-keyed dates (no `event_id`) whose year is the
 * event's camp-year provenance, never another event's; else the scope's year's dates no event has
 * claimed, defaulting to the active camp year. Never the server clock.
 */
export async function listAdminImportantDates(orgId: string, scope?: { year: number; eventId?: string }) {
  const active = scope ?? (await getActiveYear(orgId));
  if (!active) throw new SettingsError("conflict", "No active camp year");
  const eventId = scope?.eventId;
  return dbAdmin
    .select({
      id: importantDates.id,
      title: importantDates.title,
      description: importantDates.description,
      date: importantDates.date,
      endDate: importantDates.endDate,
      category: importantDates.category,
      notifyDaysBefore: importantDates.notifyDaysBefore,
      isSystem: importantDates.isSystem,
      slug: importantDates.slug,
      eventId: importantDates.eventId,
    })
    .from(importantDates)
    .where(
      and(
        eq(importantDates.orgId, orgId),
        importantDatesScopeCondition(
          orgId,
          eventId ? { kind: "event", eventId } : { kind: "annual", year: active.year },
        ),
      ),
    )
    .orderBy(asc(importantDates.date));
}
/**
 * Insert a custom date, refusing an archived event at the insert, not only at scope resolution
 * (ADR-132, playa-0i3qp.11.19). A resolved scope is a pre-check: the event can be archived before
 * the insert. Lock order (event-row-lock-order.md): the org KEY SHARE for the `org_id` foreign key,
 * then the event FOR SHARE, held to commit so an archive waits for this insert.
 *
 * An annual date (`eventId` null) decides year ownership like an event create (playa-0i3qp.11.81):
 * it takes the org FOR NO KEY UPDATE first, inserts, then links the year's NULL-event dates to the
 * year's sole owner, if any. Without the lock, an insert racing an event create into the same year
 * missed that event's uncommitted link and stayed annual in an owned year.
 */
export async function insertImportantDate(
  orgId: string,
  values: Omit<typeof importantDates.$inferInsert, "orgId">,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const eventId = values.eventId ?? null;
    if (eventId === null) {
      await lockOrgYearOwnership(tx, orgId);
      await tx.insert(importantDates).values({ ...values, orgId });
      await linkYearDates(tx, orgId, values.year);
      return;
    }
    await lockOrgKeyShare(tx, orgId);
    await assertEventWritable(tx, orgId, eventId);
    await tx.insert(importantDates).values({ ...values, orgId });
  });
}

export async function updateAdminImportantDates(orgId: string, operation: z.infer<typeof dateOperationSchema>) {
  if (operation.action === "create") {
    await insertImportantDate(orgId, {
      ...operation.input,
      eventId: operation.eventId ?? null,
      year: Number(operation.input.date.slice(0, 4)),
      isSystem: false,
    });
    return { success: true as const };
  }
  await dbAdmin.transaction(async (tx) => {
    const row = await lockWritableImportantDate(tx, orgId, operation.id, {
      lock: operation.action === "delete" ? "update" : "no key update",
    });
    if (!row) throw new SettingsError("not_found", "Important date not found");
    if (operation.action === "delete") {
      if (row.isSystem) throw new SettingsError("conflict", "System dates cannot be deleted");
      await tx.delete(importantDates).where(and(eq(importantDates.orgId, orgId), eq(importantDates.id, row.id)));
    } else {
      await tx
        .update(importantDates)
        .set({
          ...operation.input,
          year: Number(operation.input.date.slice(0, 4)),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(importantDates.orgId, orgId), eq(importantDates.id, row.id)));
    }
  });
  return { success: true as const };
}
