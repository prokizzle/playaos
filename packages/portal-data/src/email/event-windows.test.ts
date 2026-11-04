import { beforeEach, describe, expect, it, vi } from "vitest";

const chain = vi.hoisted(() => {
  const orderBy = vi.fn();
  const groupBy = vi.fn(() => ({ orderBy }));
  const where = vi.fn(() => ({ groupBy }));
  const leftJoin = vi.fn(() => ({ where }));
  const innerJoin = vi.fn(() => ({ leftJoin }));
  const from = vi.fn(() => ({ innerJoin }));
  const select = vi.fn(() => ({ from }));
  return { select, from, innerJoin, leftJoin, where, groupBy, orderBy };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: chain.select } }));
vi.mock("@playa-os/db/schema", () => ({
  events: {
    id: "e.id",
    orgId: "e.orgId",
    name: "e.name",
    status: "e.status",
    timezone: "e.timezone",
    startDate: "e.startDate",
    endDate: "e.endDate",
  },
  eventPhases: { orgId: "ph.orgId", eventId: "ph.eventId", startDate: "ph.startDate", endDate: "ph.endDate" },
  organizations: { id: "o.id", slug: "o.slug" },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));

const { eventCoversDate, isEventOpenForReminders, listPublishedEventWindows, withEventContext } = await import(
  "./event-windows"
);

const EVENT = {
  orgId: "org-1",
  slug: "waffles",
  eventId: "event-1",
  eventName: "Burning Man",
  timezone: "America/Los_Angeles",
  windowStart: "2026-08-20",
  windowEnd: "2026-09-07",
};

beforeEach(() => {
  vi.clearAllMocks();
  chain.orderBy.mockResolvedValue([]);
});

describe("listPublishedEventWindows", () => {
  it("reads published events only, joining org and phases on the event's own org", async () => {
    chain.orderBy.mockResolvedValueOnce([
      { ...EVENT },
      { ...EVENT, eventId: "event-incomplete", timezone: null, windowStart: null, windowEnd: null },
    ]);

    const windows = await listPublishedEventWindows();

    expect(windows).toEqual([EVENT]);
    expect(chain.innerJoin).toHaveBeenCalledWith(expect.anything(), { type: "eq", left: "o.id", right: "e.orgId" });
    expect(chain.leftJoin).toHaveBeenCalledWith(expect.anything(), {
      type: "and",
      args: [
        { type: "eq", left: "ph.orgId", right: "e.orgId" },
        { type: "eq", left: "ph.eventId", right: "e.id" },
      ],
    });
    expect(chain.where).toHaveBeenCalledWith({ type: "eq", left: "e.status", right: "published" });
  });

  it("falls back to the event's own dates when it has no phases, so the event stays in scope", async () => {
    // A phaseless event yields NULL min/max from the left join; least/greatest must not see them.
    chain.orderBy.mockResolvedValueOnce([{ ...EVENT, windowStart: "2026-08-30", windowEnd: "2026-09-07" }]);

    const windows = await listPublishedEventWindows();

    expect(windows).toEqual([{ ...EVENT, windowStart: "2026-08-30", windowEnd: "2026-09-07" }]);
    const selection = (
      chain.select.mock.calls[0] as unknown as [Record<string, { text: string; values: unknown[] }>]
    )[0];
    expect(selection.windowStart.text).toMatch(/least\(\?, coalesce\(min\(\?\), \?\)\)/);
    expect(selection.windowStart.values).toEqual(["e.startDate", "ph.startDate", "e.startDate"]);
    expect(selection.windowEnd.text).toMatch(/greatest\(coalesce\(\?, \?\), coalesce\(max\(\?\), \?, \?\)\)/);
    expect(selection.windowEnd.values).toEqual(["e.endDate", "e.startDate", "ph.endDate", "e.endDate", "e.startDate"]);
  });
});

describe("event window predicates", () => {
  it("treats an event as open for reminders until its envelope ends in its own timezone", () => {
    expect(isEventOpenForReminders(EVENT, new Date("2026-06-01T12:00:00Z"))).toBe(true);
    // 2026-09-08 03:00 UTC is 2026-09-07 20:00 in Los Angeles.
    expect(isEventOpenForReminders(EVENT, new Date("2026-09-08T03:00:00Z"))).toBe(true);
    expect(isEventOpenForReminders(EVENT, new Date("2026-09-08T12:00:00Z"))).toBe(false);
  });

  it("covers inclusive envelope dates only", () => {
    expect(eventCoversDate(EVENT, "2026-08-19")).toBe(false);
    expect(eventCoversDate(EVENT, "2026-08-20")).toBe(true);
    expect(eventCoversDate(EVENT, "2026-09-07")).toBe(true);
    expect(eventCoversDate(EVENT, "2026-09-08")).toBe(false);
  });

  it("adds the portal event-context param", () => {
    expect(withEventContext("https://w.playaos.app/member/profile", "e 1")).toBe(
      "https://w.playaos.app/member/profile?eventId=e+1",
    );
    expect(withEventContext("https://w.playaos.app/x?tab=a", "e1")).toBe("https://w.playaos.app/x?tab=a&eventId=e1");
  });

  it("keeps the fragment after the query and replaces an existing eventId", () => {
    expect(withEventContext("https://w.playaos.app/member/profile#photo", "e1")).toBe(
      "https://w.playaos.app/member/profile?eventId=e1#photo",
    );
    expect(withEventContext("https://w.playaos.app/x?eventId=old&tab=a#top", "e1")).toBe(
      "https://w.playaos.app/x?eventId=e1&tab=a#top",
    );
  });
});
