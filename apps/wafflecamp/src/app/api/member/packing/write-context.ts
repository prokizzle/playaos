import { z } from "zod";

import { apiError } from "@/lib/api/auth";

export const packingWriteContextSchema = z
  .object({
    profileId: z.string().min(1),
    backend: z.enum(["legacy", "playaos"]),
    year: z.number().int().min(1900).max(9999),
    /** The event the list was read for (ADR-132, playa-0i3qp.11.4.7). Absent from older clients. */
    eventId: z.string().uuid().optional(),
    writeVersion: z.literal(1),
  })
  .strict();

export type PackingWriteContext = z.infer<typeof packingWriteContextSchema>;

/** The `?eventId=` a packing read was scoped to, validated; `undefined` when none was sent. */
export const packingEventIdSchema = z.string().uuid("Invalid eventId").optional();

/** The legacy backend has no events, so an event-scoped packing call is refused, never dropped. */
export const LEGACY_EVENT_MESSAGE = "This camp's packing list is not organised by event; send no eventId";

export function packingWriteContext(
  profileId: string,
  backend: "legacy" | "playaos",
  year: number,
  eventId?: string,
): PackingWriteContext {
  return { profileId, backend, year, ...(eventId === undefined ? {} : { eventId }), writeVersion: 1 };
}

export function rejectPackingContext(context: PackingWriteContext | undefined, expected: PackingWriteContext) {
  if (!context) return null; // Older clients remain supported without rewriting their saved payloads.
  if (expected.backend === "legacy" && context.eventId !== undefined) return apiError(LEGACY_EVENT_MESSAGE, 400);
  if (
    context.profileId !== expected.profileId ||
    context.backend !== expected.backend ||
    context.year !== expected.year ||
    context.eventId !== expected.eventId
  ) {
    return apiError("Packing context changed. Your saved edit has not been applied.", 409);
  }
  return null;
}
