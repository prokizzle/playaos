// Same acceptance as the producer's z.string().uuid() (zod 4): RFC 9562 version and variant
// nibbles, plus the nil and max UUIDs, so producer and consumer agree on what is canonical.
const UUID_RE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;

/**
 * Canonical event identity on a queue message (playa-0i3qp.11.4.1).
 *
 * Returns the message's `eventId`, or `undefined` when the field is absent (org-wide and legacy
 * messages enqueued before event identity existed). Producers never send `null`, so `null` is
 * malformed like any other non-UUID. Consumers handle `undefined` as org-wide and
 * never infer an event from a year or the current date. A present but malformed value
 * throws, so the message retries and lands in the DLQ instead of being misattributed.
 */
export function readEventId(message: Record<string, unknown>): string | undefined {
  const raw = message.eventId;
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || !UUID_RE.test(raw)) {
    throw new Error("Invalid eventId on queue message");
  }
  return raw;
}

/** Notification `data` for an already-read `eventId`: carries it only when the message is event-scoped. */
export function withEventId(eventId: string | undefined, data?: Record<string, string>): Record<string, string> {
  return eventId ? { ...data, eventId } : { ...data };
}

/** Notification `data` for a message: carries `eventId` only when the message is event-scoped. */
export function eventScopedData(message: Record<string, unknown>, data?: Record<string, string>): Record<string, string> {
  return withEventId(readEventId(message), data);
}
