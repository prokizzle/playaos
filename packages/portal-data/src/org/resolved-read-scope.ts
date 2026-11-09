/**
 * A read scope the caller has already resolved (ADR-132): one event, or the annual year path.
 * `year` is the event's legacy camp-year provenance, else its start year, so year-keyed rows that
 * have no event linkage yet can still be read for an event. Readers never derive a year from the
 * active camp year or the server clock.
 */
export type ResolvedReadScope = { kind: "event"; eventId: string; year: number } | { kind: "annual"; year: number };
