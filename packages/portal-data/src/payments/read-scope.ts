/**
 * Resolved scope for a finance read or write (ADR-132). The caller resolves it first, so `year` is
 * never a clock guess. With `eventId` the operation is event-scoped and `year` only labels it;
 * without it the operation takes the annual (`event_id IS NULL` era) path for `year`.
 */
export interface PaymentReadScope {
  year: number;
  eventId?: string;
}
