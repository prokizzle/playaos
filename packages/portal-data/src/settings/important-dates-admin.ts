import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { and, asc, eq, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";

import { assertEventWritable } from "../org/event-writable";
import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "./admin";

/**
 * Lock one important date for an update or delete, then refuse it when its event is archived
 * (ADR-132, playa-0i3qp.11.2.35). Order: the date row, then its event FOR SHARE, as the fee tier
 * edit does (event-row-lock-order.md), held to commit so an archive of the event waits for this
 * write. `where` narrows the lookup (the portal's rendered scope); a miss returns undefined and
 * locks nothing. An annual date (no event) is always writable.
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
  const [row] = await tx
    .select({ id: importantDates.id, eventId: importantDates.eventId, isSystem: importantDates.isSystem })
    .from(importantDates)
    .where(and(eq(importantDates.orgId, orgId), eq(importantDates.id, id), options.where))
    .limit(1)
    .for(options.lock);
  if (!row) return undefined;
  await assertEventWritable(tx, orgId, row.eventId ?? options.scopeEventId ?? null);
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
 * Admin camp dates for a resolved scope (ADR-132): with `eventId`, that event's dates plus the
 * scope year's unscoped (annual and system) dates, never another event's; else the scope's year,
 * defaulting to the active camp year. Never the server clock.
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
        eventId
          ? or(
              eq(importantDates.eventId, eventId),
              and(isNull(importantDates.eventId), eq(importantDates.year, active.year)),
            )
          : eq(importantDates.year, active.year),
      ),
    )
    .orderBy(asc(importantDates.date));
}
export async function updateAdminImportantDates(orgId: string, operation: z.infer<typeof dateOperationSchema>) {
  if (operation.action === "create") {
    await dbAdmin.insert(importantDates).values({
      ...operation.input,
      orgId,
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
