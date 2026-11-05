/**
 * Resolved scope for a finance read (ADR-132). The caller resolves it first, so `year` is never a
 * clock guess. With `eventId` the read is event-scoped and `year` only labels the response; without
 * it the read takes the annual (`event_id IS NULL` era) path for `year`.
 */
export interface PaymentReadScope {
  year: number;
  eventId?: string;
}
