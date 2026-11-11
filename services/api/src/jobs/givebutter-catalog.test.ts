import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  orgs: vi.fn(),
  orderBy: vi.fn(),
  stamp: vi.fn(),
  getCatalog: vi.fn(),
  updateCatalog: vi.fn(),
  logError: vi.fn(),
  configuredYear: vi.fn(),
  yearEvents: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        leftJoin: (_table: unknown, on: unknown) => ({
          where: () => ({
            orderBy: (...order: unknown[]) => {
              m.orderBy(on, ...order);
              return m.orgs();
            },
          }),
        }),
      }),
    }),
    insert: () => ({ values: (row: unknown) => ({ onConflictDoUpdate: () => m.stamp(row) }) }),
  },
}));
vi.mock("@playa-os/portal-data/settings/givebutter-catalog-admin", () => ({
  getAdminGivebutterCatalog: m.getCatalog,
  updateAdminGivebutterCatalog: m.updateCatalog,
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: m.logError }));
vi.mock("@playa-os/db", () => ({ getCampYearEvents: m.yearEvents }));
vi.mock("../lib/event-scope", () => ({ requireConfiguredCampYear: m.configuredYear }));

import { sql } from "drizzle-orm";

import {
  CATALOG_ATTEMPTED_KEY,
  CATALOG_STALE_MS,
  runGivebutterCatalogSync,
  runGivebutterTierDriftCheck,
  TIER_DRIFT_CHECKED_KEY,
} from "./givebutter-catalog";

const dialect = new PgDialect();
/** Renders the stamp join + ORDER BY the job passed, so the tests pin the real SQL. */
function renderedOrder() {
  const [on, ...order] = m.orderBy.mock.calls[0] as Parameters<typeof sql>[1][];
  return dialect.sqlToQuery(sql`${on} order by ${sql.join(order, sql`, `)}`);
}

/**
 * In-memory stand-in for `camp_settings` stamps, sorted the way the rendered ORDER BY says
 * (stalest first, never-stamped first, then org id).
 */
function stampStore(orgIds: string[]) {
  const stamps = new Map<string, string>();
  let tick = 0;
  const stamp = (orgId: string) => stamps.set(orgId, new Date(Date.UTC(2027, 0, 1) + ++tick).toISOString());
  m.orgs.mockImplementation(async () =>
    [...orgIds]
      .sort((a, b) => (stamps.get(a) ?? "").localeCompare(stamps.get(b) ?? "") || a.localeCompare(b))
      .map((orgId) => ({ orgId })),
  );
  return { stamp };
}

/** A deadline that passes once `budget` camps have started. */
function deadlineAfter(budget: number, started: () => number) {
  const now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => (started() >= budget ? now + 1 : now - 1));
  return now;
}

const NOW = Date.parse("2027-06-01T12:00:00Z");
const later = () => Date.now() + 60_000;
const fresh = new Date(NOW - 60_000).toISOString();

function catalog(overrides: { status?: string; active?: boolean; lastSyncedAt?: string; tier?: boolean } = {}) {
  return {
    campaigns: [
      { id: 42, title: "Dues", status: overrides.status ?? "active", lastSyncedAt: overrides.lastSyncedAt ?? fresh },
    ],
    items: [{ id: 17, campaignId: 42, name: "Base", price: 500, active: overrides.active ?? true }],
    activeTier: overrides.tier === false ? null : { tier: "base_dues", campaignId: 42, itemId: 17 },
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  m.orgs.mockResolvedValue([{ orgId: "org-a" }, { orgId: "org-b" }]);
  m.updateCatalog.mockResolvedValue({ campaigns: 1, items: 1 });
  m.getCatalog.mockResolvedValue(catalog());
  m.configuredYear.mockResolvedValue(2030);
  m.yearEvents.mockImplementation(async (orgId: string) => [{ id: `event-${orgId}`, name: "Burn" }]);
});

describe("runGivebutterCatalogSync", () => {
  it("syncs every camp with an active integration and keeps going past one failure", async () => {
    m.updateCatalog.mockRejectedValueOnce(new Error("provider down"));
    await expect(runGivebutterCatalogSync({ deadlineAt: later() })).resolves.toEqual({
      orgs: 2,
      synced: 1,
      orgErrors: 1,
      deadlineHit: false,
    });
    expect(m.updateCatalog.mock.calls).toEqual([
      ["org-a", { action: "sync" }],
      ["org-b", { action: "sync" }],
    ]);
    expect(m.logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "cron:givebutter-catalog-sync",
      extra: { orgId: "org-a" },
    });
  });

  it("stops starting camps once the deadline passes", async () => {
    await expect(runGivebutterCatalogSync({ deadlineAt: Date.now() - 1 })).resolves.toMatchObject({
      synced: 0,
      deadlineHit: true,
    });
    expect(m.updateCatalog).not.toHaveBeenCalled();
  });

  it("walks camps stalest-first by the attempt stamp, never-attempted first", async () => {
    await runGivebutterCatalogSync({ deadlineAt: later() });
    const { sql: text, params } = renderedOrder();
    expect(text).toContain('"camp_settings"."key" = $1');
    expect(params).toEqual([CATALOG_ATTEMPTED_KEY]);
    expect(text).toContain(
      'order by "camp_settings"."updated_at" asc nulls first, "givebutter_integrations"."org_id" asc',
    );
  });

  it("stamps every attempted camp, failures included, so a failing camp cannot lead every run", async () => {
    m.updateCatalog.mockRejectedValueOnce(new Error("revoked key"));
    await runGivebutterCatalogSync({ deadlineAt: later() });
    expect(m.stamp.mock.calls.map(([row]) => [row.orgId, row.key])).toEqual([
      ["org-a", CATALOG_ATTEMPTED_KEY],
      ["org-b", CATALOG_ATTEMPTED_KEY],
    ]);
  });

  it("does not let a failing camp starve healthy ones across runs", async () => {
    const { stamp } = stampStore(["org-a", "org-b", "org-c"]);
    m.stamp.mockImplementation(async (row: { orgId: string }) => stamp(row.orgId));
    m.updateCatalog.mockImplementation(async (orgId: string) => {
      if (orgId === "org-a") throw new Error("hangs then fails");
      return { campaigns: 1, items: 1 };
    });
    const deadlineAt = deadlineAfter(1, () => m.updateCatalog.mock.calls.length);
    await runGivebutterCatalogSync({ deadlineAt });
    m.updateCatalog.mockClear();
    await runGivebutterCatalogSync({ deadlineAt });
    expect(m.updateCatalog.mock.calls.map(([orgId]) => orgId)).toEqual(["org-b"]);
  });

  it("leads the next run with the camps the deadline skipped", async () => {
    const { stamp } = stampStore(["org-a", "org-b", "org-c", "org-d"]);
    m.stamp.mockImplementation(async (row: { orgId: string }) => stamp(row.orgId));
    const deadlineAt = deadlineAfter(2, () => m.updateCatalog.mock.calls.length);
    await expect(runGivebutterCatalogSync({ deadlineAt })).resolves.toMatchObject({ synced: 2, deadlineHit: true });
    m.updateCatalog.mockClear();
    await runGivebutterCatalogSync({ deadlineAt });
    expect(m.updateCatalog.mock.calls.map(([orgId]) => orgId)).toEqual(["org-c", "org-d"]);
  });
});

describe("runGivebutterTierDriftCheck", () => {
  const run = () => runGivebutterTierDriftCheck({ deadlineAt: later(), nowMs: NOW });

  it("reports nothing when the mapped campaign and item are active and the catalog is fresh", async () => {
    await expect(run()).resolves.toEqual({ orgs: 2, checked: 2, orgErrors: 0, deadlineHit: false, findings: [] });
  });

  it("checks the tier mapped for each event of the camp's configured year (ADR-132)", async () => {
    await run();
    expect(m.yearEvents).toHaveBeenCalledWith("org-a", 2030);
    expect(m.getCatalog).toHaveBeenCalledWith("org-a", { year: 2030, eventId: "event-org-a" });
  });

  it("checks every event of a year with two events, and reports each finding with its event", async () => {
    m.orgs.mockResolvedValue([{ orgId: "org-a" }]);
    m.yearEvents.mockResolvedValue([
      { id: "burn", name: "Burn" },
      { id: "work-weekend", name: "Work weekend" },
    ]);
    m.getCatalog.mockImplementation(async (_orgId: string, scope: { eventId?: string }) =>
      catalog(scope.eventId === "work-weekend" ? { tier: false } : {}),
    );
    await expect(run()).resolves.toEqual({
      orgs: 1,
      checked: 1,
      orgErrors: 0,
      deadlineHit: false,
      findings: [
        expect.objectContaining({ orgId: "org-a", year: 2030, eventId: "work-weekend", kind: "no_tier_configured" }),
      ],
    });
    expect(m.getCatalog.mock.calls).toEqual([
      ["org-a", { year: 2030, eventId: "burn" }],
      ["org-a", { year: 2030, eventId: "work-weekend" }],
    ]);
    expect(m.logError).not.toHaveBeenCalled();
  });

  it("checks the annual tier when the configured year has no events", async () => {
    m.orgs.mockResolvedValue([{ orgId: "org-a" }]);
    m.yearEvents.mockResolvedValue([]);
    m.getCatalog.mockResolvedValue(catalog({ tier: false }));
    const { findings } = await run();
    expect(m.getCatalog.mock.calls).toEqual([["org-a", { year: 2030 }]]);
    expect(findings).toEqual([expect.objectContaining({ orgId: "org-a", year: 2030, kind: "no_tier_configured" })]);
    expect(findings[0]).not.toHaveProperty("eventId");
  });

  it("counts a camp with no configured camp year as an org error and keeps going", async () => {
    m.configuredYear.mockRejectedValueOnce(new Error("Specify eventId or year: no active camp year is configured"));
    await expect(run()).resolves.toMatchObject({ checked: 1, orgErrors: 1 });
    expect(m.logError).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ tier: false }, "no_tier_configured"],
    [{ status: "inactive" }, "campaign_inactive"],
    [{ active: false }, "item_inactive"],
    [{ lastSyncedAt: new Date(NOW - CATALOG_STALE_MS - 1).toISOString() }, "catalog_stale"],
  ] as const)("flags %o as %s", async (overrides, kind) => {
    m.orgs.mockResolvedValue([{ orgId: "org-a" }]);
    m.getCatalog.mockResolvedValue(catalog(overrides));
    const { findings } = await run();
    expect(findings).toEqual([expect.objectContaining({ orgId: "org-a", kind })]);
  });

  it("counts a camp whose catalog cannot be read as an org error", async () => {
    m.getCatalog.mockRejectedValueOnce(new Error("No active camp year"));
    await expect(run()).resolves.toMatchObject({ checked: 1, orgErrors: 1, findings: [] });
  });

  it("stamps every checked camp, including failures and findings, and orders by that stamp", async () => {
    m.getCatalog
      .mockRejectedValueOnce(new Error("No active camp year"))
      .mockResolvedValueOnce(catalog({ tier: false }));
    await run();
    expect(m.stamp.mock.calls.map(([row]) => [row.orgId, row.key])).toEqual([
      ["org-a", TIER_DRIFT_CHECKED_KEY],
      ["org-b", TIER_DRIFT_CHECKED_KEY],
    ]);
    const { sql: text, params } = renderedOrder();
    expect(params).toEqual([TIER_DRIFT_CHECKED_KEY]);
    expect(text).toContain('order by "camp_settings"."updated_at" asc nulls first');
  });

  it("keeps going when a stamp write fails", async () => {
    m.stamp.mockRejectedValueOnce(new Error("db down"));
    await expect(run()).resolves.toMatchObject({ checked: 2, orgErrors: 0 });
    expect(m.logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "cron:givebutter-tier-drift-check.stamp",
      extra: { orgId: "org-a" },
    });
  });

  it("leads the next run with the camps the deadline skipped", async () => {
    const { stamp } = stampStore(["org-a", "org-b", "org-c", "org-d"]);
    m.stamp.mockImplementation(async (row: { orgId: string }) => stamp(row.orgId));
    const deadlineAt = deadlineAfter(2, () => m.getCatalog.mock.calls.length);
    await expect(runGivebutterTierDriftCheck({ deadlineAt, nowMs: NOW })).resolves.toMatchObject({
      checked: 2,
      deadlineHit: true,
    });
    m.getCatalog.mockClear();
    await runGivebutterTierDriftCheck({ deadlineAt, nowMs: NOW });
    expect(m.getCatalog.mock.calls.map(([orgId]) => orgId)).toEqual(["org-c", "org-d"]);
  });
});
