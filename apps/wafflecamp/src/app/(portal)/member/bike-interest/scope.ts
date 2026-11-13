import { z } from "zod";

const yearSchema = z.number().int().min(2000).max(2100);

/**
 * The scope the bike-interest nudge email links with (ADR-132): `?eventId=&year=` for an event's
 * nudge (the year it resolved, which an unmapped, undated event needs), `?year=` for an annual one.
 * With neither, the page and action use the configured camp year.
 */
export const bikeInterestScopeSchema = z.union([
  z.object({ eventId: z.string().uuid(), year: yearSchema.optional() }).strict(),
  z.object({ year: yearSchema }).strict(),
  z.object({}).strict(),
]);

export type BikeInterestScope = z.infer<typeof bikeInterestScopeSchema>;

/** `in` cannot narrow the empty member (`Record<string, never>`), so the branches use these guards. */
export function isEventBikeScope(scope: BikeInterestScope): scope is { eventId: string; year?: number } {
  return "eventId" in scope && typeof scope.eventId === "string";
}

export function isYearBikeScope(scope: BikeInterestScope): scope is { year: number } {
  return !isEventBikeScope(scope) && "year" in scope && typeof scope.year === "number";
}

type SearchParams = Record<string, string | string[] | undefined>;

/** Read the link's scope. A malformed or repeated value is ignored, never guessed. */
export function parseBikeInterestScope(params: SearchParams): BikeInterestScope {
  const year = parseYear(params.year);
  const eventId = params.eventId;
  if (eventId !== undefined) {
    // A malformed event never falls back to the annual year: that would save to another scope.
    if (typeof eventId !== "string" || !z.string().uuid().safeParse(eventId).success) return {};
    return year === undefined ? { eventId } : { eventId, year };
  }
  return year === undefined ? {} : { year };
}

function parseYear(value: string | string[] | undefined): number | undefined {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) return undefined;
  const parsed = yearSchema.safeParse(Number(value));
  return parsed.success ? parsed.data : undefined;
}
