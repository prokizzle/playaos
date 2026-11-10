import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({ resolveEventScope: vi.fn() }));

import { type DuesWidgetScope, duesWidgetScopeCondition, preferEventWidgets } from "../dues-widgets";

const dialect = new PgDialect();
const render = (scope: DuesWidgetScope) => dialect.sqlToQuery(duesWidgetScopeCondition(scope));

describe("duesWidgetScopeCondition (playa-0i3qp.11.94)", () => {
  it("reads a camp year's event-less widgets on the annual path", () => {
    const { sql, params } = render({ kind: "annual", year: 2026 });
    expect(sql).toBe('("givebutter_widgets"."year" = $1 and "givebutter_widgets"."event_id" is null)');
    expect(params).toEqual([2026]);
  });

  it("reads only the event's own widgets for an event with no legacy camp year", () => {
    const { sql, params } = render({ kind: "event", eventId: "event-a", legacySourceYear: null });
    expect(sql).toBe('"givebutter_widgets"."event_id" = $1');
    expect(params).toEqual(["event-a"]);
  });

  it("adds the source year's event-less widgets for a backfilled main event", () => {
    const { sql, params } = render({ kind: "event", eventId: "event-a", legacySourceYear: 2026 });
    expect(sql).toBe(
      '("givebutter_widgets"."event_id" = $1 or ("givebutter_widgets"."event_id" is null and "givebutter_widgets"."year" = $2))',
    );
    expect(params).toEqual(["event-a", 2026]);
  });
});

describe("preferEventWidgets", () => {
  it("keeps one widget per tier, the event row winning in either order, sorted by tier", () => {
    const widgets = preferEventWidgets([
      { tierKey: "supporter", widgetId: "event-sup", label: null, eventId: "event-a", isActive: true },
      { tierKey: "supporter", widgetId: "legacy-sup", label: null, eventId: null, isActive: true },
      { tierKey: "base", widgetId: "legacy-base", label: "Base", eventId: null, isActive: true },
      { tierKey: "base", widgetId: "event-base", label: "Base", eventId: "event-a", isActive: true },
    ]);

    expect(widgets).toEqual([
      { tierKey: "base", widgetId: "event-base", label: "Base" },
      { tierKey: "supporter", widgetId: "event-sup", label: null },
    ]);
  });

  it("drops a tier whose event widget is inactive instead of falling back to the legacy one", () => {
    const widgets = preferEventWidgets([
      { tierKey: "base", widgetId: "legacy-base", label: null, eventId: null, isActive: true },
      { tierKey: "base", widgetId: "event-base", label: null, eventId: "event-a", isActive: false },
      { tierKey: "patron", widgetId: "legacy-patron", label: null, eventId: null, isActive: false },
      { tierKey: "supporter", widgetId: "legacy-sup", label: null, eventId: null, isActive: true },
    ]);

    expect(widgets).toEqual([{ tierKey: "supporter", widgetId: "legacy-sup", label: null }]);
  });
});
