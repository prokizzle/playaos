import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  findFirst: vi.fn(),
  where: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { givebutterIntegrations: { findFirst: h.findFirst } },
    select: () => ({ from: () => ({ where: h.where }) }),
  },
}));

import { loadRvFeeWidgets } from "./queries";

const dialect = new PgDialect();
const renderedWhere = () => dialect.sqlToQuery(h.where.mock.calls[0]?.[0] as SQL);

beforeEach(() => {
  h.findFirst.mockReset().mockResolvedValue({ widgetAccountId: "acct-1" });
  h.where
    .mockReset()
    .mockResolvedValue([
      { id: "w-1", category: "rv_addon", tierKey: "30", widgetId: "rv30", label: null, isActive: true, year: null },
    ]);
});

describe("loadRvFeeWidgets (playa-0i3qp.11.63)", () => {
  it("reads only the event's own widgets on the event path", async () => {
    const result = await loadRvFeeWidgets("org-1", { kind: "event", eventId: "event-a", year: 2027 });

    const { sql, params } = renderedWhere();
    expect(sql).toBe(
      '("givebutter_widgets"."is_active" = $1 and "givebutter_widgets"."org_id" = $2 and "givebutter_widgets"."event_id" = $3)',
    );
    expect(params).toEqual([true, "org-1", "event-a"]);
    // An event widget carries no year; it takes the rendered one.
    expect(result).toEqual({
      widgets: [
        {
          id: "w-1",
          category: "rv_addon",
          tier_key: "30",
          widget_id: "rv30",
          label: null,
          is_active: true,
          year: 2027,
        },
      ],
      givebutterAccountId: "acct-1",
    });
  });

  it("reads the camp year's event-less widgets on the annual path", async () => {
    await loadRvFeeWidgets("org-1", { kind: "annual", year: 2026 });

    const { sql, params } = renderedWhere();
    expect(sql).toBe(
      '("givebutter_widgets"."is_active" = $1 and "givebutter_widgets"."org_id" = $2 and ("givebutter_widgets"."year" = $3 and "givebutter_widgets"."event_id" is null))',
    );
    expect(params).toEqual([true, "org-1", 2026]);
  });

  it("returns no account when the org has no active Givebutter integration", async () => {
    h.findFirst.mockResolvedValue(undefined);

    const result = await loadRvFeeWidgets("org-1", { kind: "annual", year: 2026 });

    expect(result.givebutterAccountId).toBeNull();
  });
});
