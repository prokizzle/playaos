import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const insertReturning = vi.fn();
  const makeValuesResult = () => {
    const onConflictDoNothing = vi.fn(() => ({
      returning: (...args: unknown[]) => insertReturning(...args),
    }));
    return Object.assign(Promise.resolve(undefined), { onConflictDoNothing });
  };
  const insertChain = { values: vi.fn(() => makeValuesResult()) };

  // Allow awaiting where() directly (menu / admin email queries) or chaining .limit().
  const makeWhere = (rows: unknown[]) =>
    Object.assign(Promise.resolve(rows), {
      limit: vi.fn().mockResolvedValue(rows),
    });
  let whereQueue: unknown[][] = [];
  const selectWhereImpl = vi.fn(() => {
    const rows = whereQueue.shift() ?? [];
    return makeWhere(rows);
  });
  const selectFrom = vi.fn(() => ({
    innerJoin: vi.fn(() => ({ where: selectWhereImpl })),
    where: selectWhereImpl,
  }));
  const select = vi.fn(() => ({ from: selectFrom }));

  return {
    query: {
      campSettings: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    select,
    insertReturning,
    selectWhereImpl,
    setWhereQueue: (queues: unknown[][]) => {
      whereQueue = [...queues];
    },
    insertChain,
  };
});

const sendEmail = vi.hoisted(() => vi.fn());
const getKitchenBriefingSetting = vi.hoisted(() => vi.fn());
const generateKitchenBriefing = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  kitchenBriefingSends: {
    id: "kbs.id",
    orgId: "kbs.orgId",
    briefingDate: "kbs.briefingDate",
  },
  campSettings: { orgId: "cs.orgId", key: "cs.key", value: "cs.value" },
  campYears: { orgId: "cy.orgId", year: "cy.year", status: "cy.status" },
  organizations: { id: "o.id", slug: "o.slug" },
  menuItems: {
    orgId: "mi.orgId",
    year: "mi.year",
    date: "mi.date",
    mealType: "mi.mealType",
    name: "mi.name",
    description: "mi.description",
    isActive: "mi.isActive",
  },
  dailyHeadcount: {
    orgId: "dh.orgId",
    dateValue: "dh.dateValue",
    totalPresent: "dh.totalPresent",
    vegans: "dh.vegans",
    vegetarians: "dh.vegetarians",
    glutenFree: "dh.glutenFree",
    dairyFree: "dh.dairyFree",
    nutAllergies: "dh.nutAllergies",
  },
  profiles: {
    email: "p.email",
    orgId: "p.orgId",
    role: "p.role",
    status: "p.status",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  inArray: vi.fn((left: unknown, right: unknown) => ({ type: "inArray", left, right })),
}));
vi.mock("./client", () => ({ sendEmail }));
vi.mock("../settings/kitchen-briefing-settings", () => ({ getKitchenBriefingSetting }));
vi.mock("../ai", () => ({ generateKitchenBriefing }));
vi.mock("./templates/kitchen-briefing", () => ({
  KitchenBriefingEmail: () => null,
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const { campLocalDate, claimKitchenBriefingSend, resolveTimeZone, runKitchenBriefing, runOrgKitchenBriefing } =
  await import("./send-kitchen-briefing");

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.insertReturning.mockResolvedValue([{ id: "claim-1" }]);
  sendEmail.mockResolvedValue({ success: true });
  getKitchenBriefingSetting.mockResolvedValue({ enabled: true, recipientEmail: "kitchen@camp.example" });
  generateKitchenBriefing.mockResolvedValue("Prep oats. Watch nut allergies.");
  dbMock.query.campSettings.findFirst.mockResolvedValue({ value: "America/Los_Angeles" });
  dbMock.setWhereQueue([]);
});

describe("resolveTimeZone / campLocalDate", () => {
  it("falls back on invalid IANA zones", () => {
    expect(resolveTimeZone("Not/AZone")).toBe("America/Los_Angeles");
    expect(resolveTimeZone("America/Denver")).toBe("America/Denver");
  });

  it("formats the camp-local calendar date", () => {
    // 2026-09-17 02:00 UTC is still 2026-09-16 in America/Los_Angeles.
    expect(campLocalDate("America/Los_Angeles", new Date("2026-09-17T02:00:00Z"))).toBe("2026-09-16");
  });
});

describe("claimKitchenBriefingSend", () => {
  it("returns true when the insert wins", async () => {
    dbMock.insertReturning.mockResolvedValueOnce([{ id: "1" }]);
    await expect(claimKitchenBriefingSend({ orgId: "org-1", briefingDate: "2026-09-16" })).resolves.toBe(true);
  });

  it("returns false on conflict", async () => {
    dbMock.insertReturning.mockResolvedValueOnce([]);
    await expect(claimKitchenBriefingSend({ orgId: "org-1", briefingDate: "2026-09-16" })).resolves.toBe(false);
  });
});

describe("runOrgKitchenBriefing", () => {
  it("skips when the camp has not opted in", async () => {
    getKitchenBriefingSetting.mockResolvedValueOnce({ enabled: false, recipientEmail: null });
    const stats = await runOrgKitchenBriefing("org-1", 2026);
    expect(stats.skippedDisabled).toBe(1);
    expect(generateKitchenBriefing).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("skips before AI when there is no menu for the local date", async () => {
    dbMock.setWhereQueue([[]]); // menu
    const stats = await runOrgKitchenBriefing("org-1", 2026, {
      now: new Date("2026-09-16T12:00:00Z"),
    });
    expect(stats.skippedNoMenu).toBe(1);
    expect(stats.localDate).toBe("2026-09-16");
    expect(generateKitchenBriefing).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("claims, generates, and emails the configured recipient", async () => {
    dbMock.setWhereQueue([
      [{ mealType: "breakfast", name: "Oatmeal", description: null }], // menu
      [{ totalPresent: 40, vegans: 2, vegetarians: 4, glutenFree: 1, dairyFree: 0, nutAllergies: 3 }], // headcount
    ]);

    const stats = await runOrgKitchenBriefing("org-1", 2026, {
      now: new Date("2026-09-16T12:00:00Z"),
    });

    expect(stats).toMatchObject({ sent: 1, claimed: 1, localDate: "2026-09-16" });
    expect(generateKitchenBriefing).toHaveBeenCalledOnce();
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "kitchen@camp.example",
        emailType: "kitchen_briefing",
        orgId: "org-1",
        subject: "Kitchen prep briefing — 2026-09-16",
      }),
    );
  });

  it("skips AI when the ledger claim loses", async () => {
    dbMock.setWhereQueue([[{ mealType: "lunch", name: "Tacos", description: null }]]);
    dbMock.insertReturning.mockResolvedValueOnce([]);

    const stats = await runOrgKitchenBriefing("org-1", 2026, {
      now: new Date("2026-09-16T12:00:00Z"),
    });

    expect(stats.skipped).toBe(1);
    expect(stats.claimed).toBe(0);
    expect(generateKitchenBriefing).not.toHaveBeenCalled();
  });

  it("keeps the claim when AI fails so a rerun does not re-bill", async () => {
    dbMock.setWhereQueue([[{ mealType: "dinner", name: "Stew", description: null }], []]);
    generateKitchenBriefing.mockRejectedValueOnce(new Error("gateway down"));

    const stats = await runOrgKitchenBriefing("org-1", 2026, {
      now: new Date("2026-09-16T12:00:00Z"),
    });

    expect(stats.claimed).toBe(1);
    expect(stats.sent).toBe(0);
    expect(stats.aiFailed).toBe(true);
    expect(stats.skipped).toBe(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("runKitchenBriefing", () => {
  it("loops active camp years and aggregates stats", async () => {
    dbMock.setWhereQueue([
      [{ orgId: "org-1", year: 2026, slug: "waffles" }], // listOrgs
    ]);
    getKitchenBriefingSetting.mockResolvedValueOnce({ enabled: false, recipientEmail: null });

    const stats = await runKitchenBriefing();
    expect(stats.orgs).toBe(1);
    expect(stats.skippedDisabled).toBe(1);
  });
});
