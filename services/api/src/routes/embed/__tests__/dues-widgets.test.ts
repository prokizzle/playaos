import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({ resolveEventScope: vi.fn() }));

import { type DuesWidgetScope, duesWidgetScopeCondition } from "../dues-widgets";

const dialect = new PgDialect();
const render = (scope: DuesWidgetScope) => dialect.sqlToQuery(duesWidgetScopeCondition(scope));

describe("duesWidgetScopeCondition (playa-0i3qp.11.94)", () => {
  it("reads a camp year's event-less widgets on the annual path", () => {
    const { sql, params } = render({ kind: "annual", year: 2026 });
    expect(sql).toBe('("givebutter_widgets"."year" = $1 and "givebutter_widgets"."event_id" is null)');
    expect(params).toEqual([2026]);
  });

  it("reads only the event's own widgets, never a source year's event-less rows (playa-0i3qp.11.95)", () => {
    const { sql, params } = render({ kind: "event", eventId: "event-a" });
    expect(sql).toBe('"givebutter_widgets"."event_id" = $1');
    expect(params).toEqual(["event-a"]);
  });
});
