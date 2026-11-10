import { beforeEach, describe, expect, it, vi } from "vitest";

type Filter = unknown;

const dbMock = vi.hoisted(() => {
  // Stateful stand-in for the kitchen_briefing_sends event unique index.
  const ledger = new Set<string>();
  const conflictConfigs: unknown[] = [];
  const values = vi.fn((row: Record<string, unknown>) => ({
    onConflictDoNothing: vi.fn((config: unknown) => {
      conflictConfigs.push(config);
      return {
        returning: vi.fn(async () => {
          const key = [row.orgId, row.eventId, row.briefingDate].map(String).join("|");
          if (ledger.has(key)) return [];
          ledger.add(key);
          return [{ id: `claim-${ledger.size}` }];
        }),
      };
    }),
  }));
  const insertChain = { values };

  // Rows are a function of the table read and its filter, so call order does not matter.
  let rowsFor: (table: string, filter: Filter) => unknown[] = () => [];
  const selectFrom = vi.fn((table: { __name: string }) => {
    const where = vi.fn((filter: Filter) => {
      const rows = rowsFor(table.__name, filter);
      const result = Promise.resolve(rows);
      return Object.assign(result, { limit: vi.fn().mockResolvedValue(rows), orderBy: vi.fn(() => result) });
    });
    return { where };
  });
  const select = vi.fn(() => ({ from: selectFrom }));

  return {
    insert: vi.fn(() => insertChain),
    select,
    selectFrom,
    insertChain,
    ledger,
    conflictConfigs,
    setRows: (fn: (table: string, filter: Filter) => unknown[]) => {
      rowsFor = fn;
    },
  };
});

const sendEmail = vi.hoisted(() => vi.fn());
const getKitchenBriefingSetting = vi.hoisted(() => vi.fn());
const generateKitchenBriefing = vi.hoisted(() => vi.fn());
const listPublishedEventWindows = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  kitchenBriefingSends: {
    id: "kbs.id",
    orgId: "kbs.orgId",
    eventId: "kbs.eventId",
    briefingDate: "kbs.briefingDate",
  },
  menuItems: {
    __name: "menu",
    orgId: "mi.orgId",
    eventId: "mi.eventId",
    date: "mi.date",
    mealType: "mi.mealType",
    name: "mi.name",
    description: "mi.description",
    isActive: "mi.isActive",
  },
  eventDailyHeadcount: {
    __name: "headcount",
    orgId: "edh.orgId",
    eventId: "edh.eventId",
    dateValue: "edh.dateValue",
    totalPresent: "edh.totalPresent",
    vegans: "edh.vegans",
    vegetarians: "edh.vegetarians",
    glutenFree: "edh.glutenFree",
    dairyFree: "edh.dairyFree",
    nutAllergies: "edh.nutAllergies",
  },
  profiles: {
    __name: "profiles",
    email: "p.email",
    orgId: "p.orgId",
    role: "p.role",
    status: "p.status",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  asc: vi.fn((column: unknown) => ({ type: "asc", column })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  inArray: vi.fn((left: unknown, right: unknown) => ({ type: "inArray", left, right })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));
vi.mock("./client", () => ({ sendEmail }));
vi.mock("./event-windows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./event-windows")>()),
  listPublishedEventWindows,
}));
vi.mock("../settings/kitchen-briefing-settings", () => ({ getKitchenBriefingSetting }));
vi.mock("../ai", () => ({ generateKitchenBriefing }));
vi.mock("./templates/kitchen-briefing", () => ({ KitchenBriefingEmail: () => null }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const {
  campLocalDate,
  claimKitchenBriefingSend,
  listEventsNeedingBriefing,
  resolveTimeZone,
  runEventKitchenBriefing,
  runKitchenBriefing,
} = await import("./send-kitchen-briefing");

/** 2026-09-17 02:00 UTC is still 2026-09-16 in Los Angeles. */
const NOW = new Date("2026-09-17T02:00:00Z");
const BURN = { orgId: "org-1", slug: "waffles", eventId: "event-burn", eventName: "Burning Man" };
const OUTPOST = { orgId: "org-1", slug: "waffles", eventId: "event-outpost", eventName: "Outpost" };
const window = (event: typeof BURN, windowStart: string, windowEnd: string, timezone = "America/Los_Angeles") => ({
  ...event,
  timezone,
  windowStart,
  windowEnd,
});
const BURN_WINDOW = window(BURN, "2026-08-23", "2026-09-20");

function eqValue(filter: unknown, column: string): unknown {
  if (!filter || typeof filter !== "object") return undefined;
  const node = filter as { type?: string; left?: unknown; right?: unknown; args?: unknown[] };
  if (node.type === "eq" && node.left === column) return node.right;
  for (const arg of node.args ?? []) {
    const found = eqValue(arg, column);
    if (found !== undefined) return found;
  }
  return undefined;
}

const menuFor = (eventId: string) => [{ mealType: "breakfast", name: `Oatmeal for ${eventId}`, description: null }];
const HEADCOUNT = [{ totalPresent: 40, vegans: 2, vegetarians: 4, glutenFree: 1, dairyFree: 0, nutAllergies: 3 }];

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.ledger.clear();
  dbMock.conflictConfigs.length = 0;
  dbMock.setRows(() => []);
  sendEmail.mockResolvedValue({ success: true });
  getKitchenBriefingSetting.mockResolvedValue({ enabled: true, recipientEmail: "kitchen@camp.example" });
  generateKitchenBriefing.mockResolvedValue("Prep oats. Watch nut allergies.");
  listPublishedEventWindows.mockResolvedValue([]);
});

describe("resolveTimeZone / campLocalDate", () => {
  it("falls back on invalid IANA zones", () => {
    expect(resolveTimeZone("Not/AZone")).toBe("America/Los_Angeles");
    expect(resolveTimeZone("America/Denver")).toBe("America/Denver");
  });

  it("formats the local calendar date", () => {
    expect(campLocalDate("America/Los_Angeles", NOW)).toBe("2026-09-16");
  });
});

describe("claimKitchenBriefingSend", () => {
  it("claims once per (org, event, date) and targets the event unique index", async () => {
    const key = { orgId: "org-1", eventId: "event-burn", briefingDate: "2026-09-16" };
    await expect(claimKitchenBriefingSend(key)).resolves.toBe(true);
    await expect(claimKitchenBriefingSend(key)).resolves.toBe(false);
    await expect(claimKitchenBriefingSend({ ...key, eventId: "event-outpost" })).resolves.toBe(true);
    expect(dbMock.conflictConfigs[0]).toEqual({
      target: ["kbs.orgId", "kbs.eventId", "kbs.briefingDate"],
      where: expect.objectContaining({ text: "event_id IS NOT NULL" }),
    });
  });
});

describe("runEventKitchenBriefing", () => {
  it("skips when the camp has not opted in", async () => {
    getKitchenBriefingSetting.mockResolvedValueOnce({ enabled: false, recipientEmail: null });
    const stats = await runEventKitchenBriefing(BURN_WINDOW, { now: NOW });
    expect(stats.skippedDisabled).toBe(1);
    expect(generateKitchenBriefing).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("skips before AI when the event has no menu for its local date", async () => {
    const stats = await runEventKitchenBriefing(BURN_WINDOW, { now: NOW });
    expect(stats).toMatchObject({ skippedNoMenu: 1, localDate: "2026-09-16", eventId: "event-burn" });
    expect(generateKitchenBriefing).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("reads menu and headcount for the event's own local date, scoped by org and event", async () => {
    dbMock.setRows((table) => (table === "menu" ? menuFor("event-burn") : table === "headcount" ? HEADCOUNT : []));

    const stats = await runEventKitchenBriefing(BURN_WINDOW, { now: NOW });

    expect(stats).toMatchObject({ sent: 1, claimed: 1, localDate: "2026-09-16" });
    const [menuWhere, headcountWhere] = dbMock.selectFrom.mock.results.map((r) => r.value.where.mock.calls[0]?.[0]);
    expect(eqValue(menuWhere, "mi.orgId")).toBe("org-1");
    expect(eqValue(menuWhere, "mi.eventId")).toBe("event-burn");
    expect(eqValue(menuWhere, "mi.date")).toBe("2026-09-16");
    expect(JSON.stringify(menuWhere)).not.toContain("year");
    expect(eqValue(headcountWhere, "edh.orgId")).toBe("org-1");
    expect(eqValue(headcountWhere, "edh.eventId")).toBe("event-burn");
    expect(eqValue(headcountWhere, "edh.dateValue")).toBe("2026-09-16");
    expect(generateKitchenBriefing).toHaveBeenCalledWith(
      expect.objectContaining({ date: "2026-09-16", headcount: expect.objectContaining({ total_present: 40 }) }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "kitchen@camp.example",
        emailType: "kitchen_briefing",
        orgId: "org-1",
        subject: "Kitchen prep briefing — Burning Man — 2026-09-16",
      }),
    );
  });

  it("uses the event timezone for the briefing date", async () => {
    const stats = await runEventKitchenBriefing(window(BURN, "2026-08-23", "2026-09-20", "America/New_York"), {
      now: NOW,
    });
    expect(stats.localDate).toBe("2026-09-16");
    const later = await runEventKitchenBriefing(window(BURN, "2026-08-23", "2026-09-20", "America/New_York"), {
      now: new Date("2026-09-17T05:00:00Z"),
    });
    expect(later.localDate).toBe("2026-09-17");
  });

  it("keeps the claim when AI fails so a rerun does not re-bill", async () => {
    dbMock.setRows((table) => (table === "menu" ? menuFor("event-burn") : []));
    generateKitchenBriefing.mockRejectedValueOnce(new Error("gateway down"));

    const stats = await runEventKitchenBriefing(BURN_WINDOW, { now: NOW });
    expect(stats).toMatchObject({ claimed: 1, sent: 0, aiFailed: true, skipped: 1 });
    expect(sendEmail).not.toHaveBeenCalled();

    const retry = await runEventKitchenBriefing(BURN_WINDOW, { now: NOW });
    expect(retry).toMatchObject({ claimed: 0, skipped: 1 });
    expect(generateKitchenBriefing).toHaveBeenCalledOnce();
  });
});

describe("listEventsNeedingBriefing", () => {
  it("keeps only published events whose envelope covers their local date", async () => {
    listPublishedEventWindows.mockResolvedValue([
      BURN_WINDOW,
      window(OUTPOST, "2026-09-17", "2026-09-18"), // starts tomorrow in LA
    ]);
    const events = await listEventsNeedingBriefing(NOW);
    expect(events.map((event) => event.eventId)).toEqual(["event-burn"]);
  });
});

describe("two events covering the same date", () => {
  it("each get their own briefing, and a retry sends nothing new", async () => {
    listPublishedEventWindows.mockResolvedValue([BURN_WINDOW, window(OUTPOST, "2026-09-14", "2026-09-18")]);
    dbMock.setRows((table, filter) => {
      if (table === "menu") return menuFor(String(eqValue(filter, "mi.eventId")));
      if (table === "headcount") return HEADCOUNT;
      return [];
    });

    const first = await runKitchenBriefing({ now: NOW });

    expect(first).toMatchObject({ orgs: 1, events: 2, sent: 2, claimed: 2, orgErrors: 0 });
    expect(sendEmail.mock.calls.map(([msg]) => msg.subject)).toEqual([
      "Kitchen prep briefing — Burning Man — 2026-09-16",
      "Kitchen prep briefing — Outpost — 2026-09-16",
    ]);
    expect(generateKitchenBriefing.mock.calls.map(([input]) => input.menuItems[0].name)).toEqual([
      "Oatmeal for event-burn",
      "Oatmeal for event-outpost",
    ]);
    expect([...dbMock.ledger].sort()).toEqual(["org-1|event-burn|2026-09-16", "org-1|event-outpost|2026-09-16"]);

    sendEmail.mockClear();
    generateKitchenBriefing.mockClear();
    const retry = await runKitchenBriefing({ now: new Date("2026-09-17T03:00:00Z") });

    expect(retry).toMatchObject({ events: 2, sent: 0, claimed: 0, skipped: 2 });
    expect(generateKitchenBriefing).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(dbMock.ledger.size).toBe(2);
  });

  it("skips disabled orgs per event", async () => {
    listPublishedEventWindows.mockResolvedValue([BURN_WINDOW]);
    getKitchenBriefingSetting.mockResolvedValueOnce({ enabled: false, recipientEmail: null });

    const stats = await runKitchenBriefing({ now: NOW });
    expect(stats).toMatchObject({ orgs: 1, events: 1, skippedDisabled: 1 });
  });
});
