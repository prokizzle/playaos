import type { RenderableEventScope } from "@/lib/request-event-scope";

/** The event variant of a rendered scope, for tests that need a typed fixture instead of a cast. */
export type EventScopeFixture = Extract<RenderableEventScope, { kind: "event" }>;

type EventRow = EventScopeFixture["event"];

/** A complete event row, overridable per test, wrapped in an event scope for `year`. */
export function eventScopeFixture(overrides: Partial<EventRow> & Pick<EventRow, "id">, year = 2026): EventScopeFixture {
  const event: EventRow = {
    orgId: "org-1",
    slug: overrides.id,
    name: overrides.id,
    description: null,
    location: null,
    status: "published",
    startDate: null,
    endDate: null,
    timezone: null,
    registrationMode: "open",
    registrationOpensAt: null,
    registrationClosesAt: null,
    capacity: null,
    preset: null,
    featureOverrides: {},
    referenceSource: null,
    referenceId: null,
    sourceEventId: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    publishedAt: null,
    archivedAt: null,
    ...overrides,
  };
  return { kind: "event", event, year };
}
