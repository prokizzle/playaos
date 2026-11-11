import { z } from "zod";

import type { YearEventSync } from "./camp-year-event-sync";
import { finalizeCampYear, resyncCampYear, rolloverCampYear, saveCampYearLessons } from "./camp-year-lifecycle";

export const bookkeepingOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("close"), year: z.number().int().min(2000).max(2100) }).strict(),
  z.object({ action: z.literal("rollover"), year: z.number().int().min(2000).max(2099) }).strict(),
  z.object({ action: z.literal("resync"), year: z.number().int().min(2000).max(2100) }).strict(),
  z
    .object({ action: z.literal("lessons"), year: z.number().int().min(2000).max(2100), text: z.string().max(100000) })
    .strict(),
]);

/** The year a bookkeeping operation changed and its main event afterwards (playa-0i3qp.11.5.6). */
export const bookkeepingOperationResultSchema = z.object({
  success: z.literal(true),
  /** The closed, re-checked or lessons year, or the new planning year a rollover created. */
  year: z.number().int(),
  event: z
    .object({
      eventId: z.string().uuid().nullable(),
      link: z.enum(["minted", "adopted", "ambiguous", "blocked"]),
      publication: z.enum(["published", "needs_dates"]).nullable(),
      blocker: z.string().nullable(),
    })
    .nullable(),
});

export type BookkeepingOperationResult = z.infer<typeof bookkeepingOperationResultSchema>;

/**
 * REST close / rollover / resync / lessons, through the shared camp-year lifecycle. Close never
 * rolls over; resync re-checks a year's event link without changing its status.
 */
export async function runBookkeepingOperation(
  orgId: string,
  operation: z.infer<typeof bookkeepingOperationSchema>,
): Promise<BookkeepingOperationResult> {
  const done = (year: number, event: YearEventSync | null) => ({ success: true as const, year, event });
  if (operation.action === "close") {
    const closed = await finalizeCampYear(orgId, operation.year, { rollover: false });
    return done(closed.year, closed.event);
  }
  if (operation.action === "rollover") {
    const next = await rolloverCampYear(orgId, operation.year);
    return done(next.year, next.event);
  }
  if (operation.action === "resync") {
    const resynced = await resyncCampYear(orgId, operation.year);
    return done(resynced.year, resynced.event);
  }
  const saved = await saveCampYearLessons(orgId, operation.year, operation.text);
  return done(saved.year, saved.event);
}
