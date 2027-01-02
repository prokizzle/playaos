import { z } from "zod";

import type { YearEventSync } from "./camp-year-event-sync";
import {
  activateCampYear,
  finalizeCampYear,
  NEXT_YEAR_ACTIVATION_BLOCKERS,
  type NextCampYear,
  resyncCampYear,
  rolloverCampYear,
  saveCampYearLessons,
} from "./camp-year-lifecycle";

export const bookkeepingOperationSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("close"),
      year: z.number().int().min(2000).max(2100),
      /** Also start the next year and make it active, in the same transaction. */
      startNext: z.boolean().optional(),
    })
    .strict()
    // As `rollover`: no operation accepts a year after 2100, so none may start one.
    .refine((operation) => !operation.startNext || operation.year <= 2099, {
      path: ["year"],
      message: "startNext needs a year up to 2099",
    }),
  z.object({ action: z.literal("rollover"), year: z.number().int().min(2000).max(2099) }).strict(),
  z.object({ action: z.literal("activate"), year: z.number().int().min(2000).max(2100) }).strict(),
  z.object({ action: z.literal("resync"), year: z.number().int().min(2000).max(2100) }).strict(),
  z
    .object({ action: z.literal("lessons"), year: z.number().int().min(2000).max(2100), text: z.string().max(100000) })
    .strict(),
]);

const yearEventSchema = z
  .object({
    eventId: z.string().uuid().nullable(),
    link: z.enum(["minted", "adopted", "ambiguous", "blocked"]),
    publication: z.enum(["published", "needs_dates"]).nullable(),
    blocker: z.string().nullable(),
  })
  .nullable();

/** Why the year a rollover started is still in planning; null when it is active. */
const activationBlockerSchema = z.enum(NEXT_YEAR_ACTIVATION_BLOCKERS).nullable();

/** The year a bookkeeping operation changed and its main event afterwards (playa-0i3qp.11.5.6). */
export const bookkeepingOperationResultSchema = z.object({
  success: z.literal(true),
  /** The closed, activated, re-checked or lessons year, or the year a rollover started. */
  year: z.number().int(),
  event: yearEventSchema,
  /** Set by `rollover` only. */
  activationBlocker: activationBlockerSchema,
  /** The year a `close` with `startNext` started; null otherwise, or when that year was already finalized. */
  next: z
    .object({ year: z.number().int(), event: yearEventSchema, activationBlocker: activationBlockerSchema })
    .nullable(),
});

export type BookkeepingOperationResult = z.infer<typeof bookkeepingOperationResultSchema>;

/**
 * REST close / rollover / activate / resync / lessons, through the shared camp-year lifecycle. Close
 * starts the next year only with `startNext`; resync re-checks a year's event link without changing
 * its status.
 */
export async function runBookkeepingOperation(
  orgId: string,
  operation: z.infer<typeof bookkeepingOperationSchema>,
): Promise<BookkeepingOperationResult> {
  const done = (year: number, event: YearEventSync | null, next: NextCampYear | null = null) => ({
    success: true as const,
    year,
    event,
    activationBlocker: null,
    next,
  });
  if (operation.action === "close") {
    const closed = await finalizeCampYear(orgId, operation.year, { rollover: operation.startNext ?? false });
    return done(closed.year, closed.event, closed.next);
  }
  if (operation.action === "rollover") {
    const started = await rolloverCampYear(orgId, operation.year);
    return { ...done(started.year, started.event), activationBlocker: started.activationBlocker };
  }
  if (operation.action === "activate") {
    const activated = await activateCampYear(orgId, operation.year);
    return done(activated.year, activated.event);
  }
  if (operation.action === "resync") {
    const resynced = await resyncCampYear(orgId, operation.year);
    return done(resynced.year, resynced.event);
  }
  const saved = await saveCampYearLessons(orgId, operation.year, operation.text);
  return done(saved.year, saved.event);
}
