import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  // Rows returned by the widgets `dbAdmin.select(...).from(...).where(...)` chain.
  const widgetRows: { value: unknown[] } = { value: [] };
  return {
    query: {
      campKeys: { findFirst: vi.fn() },
      organizations: { findFirst: vi.fn() },
      orgConfigs: { findFirst: vi.fn() },
      campYears: { findFirst: vi.fn() },
      givebutterIntegrations: { findFirst: vi.fn() },
      legacyCampYearDetails: { findFirst: vi.fn() },
    },
    select: vi.fn(() => ({ from: () => ({ where: () => Promise.resolve(widgetRows.value) }) })),
    __widgetRows: widgetRows,
  };
});
const resolveEventScope = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({ resolveEventScope }));
vi.mock("@playa-os/db/schema", () => ({
  campKeys: {},
  campYears: {},
  givebutterIntegrations: {},
  givebutterWidgets: {},
  legacyCampYearDetails: {},
  orgConfigs: {},
  organizations: {},
}));

import { embedConfig } from "../config";

function req(path: string) {
  return embedConfig.request(path);
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.__widgetRows.value = [];
  dbMock.query.givebutterIntegrations.findFirst.mockResolvedValue(null);
  dbMock.query.legacyCampYearDetails.findFirst.mockResolvedValue(undefined);
  resolveEventScope.mockReset();
  resolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });
});

describe("GET /api/embed/v1/config", () => {
  it("returns 400 when camp_key is missing", async () => {
    const res = await req("/");
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("invalid_key");
  });

  it("returns 400 when camp_key has invalid format", async () => {
    const res = await req("/?camp_key=not-a-valid-key");
    expect(res.status).toBe(400);
  });

  it("returns 404 for unknown camp key", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000000");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("not_found");
  });

  it("returns org config for valid active key", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({
      featureFlags: { dues: true, directory: false, apply: true },
    });

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.org).toEqual({ name: "Test Camp", slug: "test-camp" });
    expect(body.features).toEqual({ dues: true, directory: false, apply: true });
    expect(body.dues).toEqual({ accountId: null, widgets: [] });
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
  });

  it("returns 404 when key is revoked", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(404);
  });

  it("returns 404 when org no longer exists", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-missing" });
    dbMock.query.organizations.findFirst.mockResolvedValue(null);
    dbMock.query.orgConfigs.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(404);
  });

  it("returns default features when org has no config", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "New Camp", slug: "new-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.features).toEqual({ dues: true, directory: true, apply: true });
  });

  it("returns the annual dues widgets for a camp year with no event", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: true } });
    dbMock.query.givebutterIntegrations.findFirst.mockResolvedValue({ widgetAccountId: "acct-camp" });
    dbMock.query.campYears.findFirst.mockResolvedValue({ year: 2026 });
    dbMock.__widgetRows.value = [
      { tierKey: "supporter", widgetId: "sup02", label: "Supporter", eventId: null, isActive: true },
      { tierKey: "base", widgetId: "base01", label: "Base", eventId: null, isActive: true },
    ];

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2026 });
    expect(body.dues.widgets).toEqual([
      { tierKey: "base", widgetId: "base01", label: "Base" },
      { tierKey: "supporter", widgetId: "sup02", label: "Supporter" },
    ]);
    expect(body.dues.accountId).toBe("acct-camp");
  });

  it("returns the year's sole event widgets, its own row winning over a legacy one", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: true } });
    dbMock.query.campYears.findFirst.mockResolvedValue({ year: 2026 });
    resolveEventScope.mockResolvedValue({ status: "event", event: { id: "event-a", status: "published" } });
    dbMock.query.legacyCampYearDetails.findFirst.mockResolvedValue({ sourceYear: 2026 });
    dbMock.__widgetRows.value = [
      { tierKey: "base", widgetId: "legacy-base", label: "Base", eventId: null, isActive: true },
      { tierKey: "base", widgetId: "event-base", label: "Base", eventId: "event-a", isActive: true },
      { tierKey: "supporter", widgetId: "legacy-sup", label: null, eventId: null, isActive: true },
    ];

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    const body = await res.json();
    expect(body.dues.widgets).toEqual([
      { tierKey: "base", widgetId: "event-base", label: "Base" },
      { tierKey: "supporter", widgetId: "legacy-sup", label: null },
    ]);
  });

  it("does not bring back a legacy widget when the event's own widget for the tier is disabled", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: true } });
    dbMock.query.campYears.findFirst.mockResolvedValue({ year: 2026 });
    resolveEventScope.mockResolvedValue({ status: "event", event: { id: "event-a", status: "published" } });
    dbMock.query.legacyCampYearDetails.findFirst.mockResolvedValue({ sourceYear: 2026 });
    dbMock.__widgetRows.value = [
      { tierKey: "base", widgetId: "legacy-base", label: "Base", eventId: null, isActive: true },
      { tierKey: "base", widgetId: "event-base", label: "Base", eventId: "event-a", isActive: false },
    ];

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect((await res.json()).dues.widgets).toEqual([]);
  });

  it.each(["draft", "archived"])("reads no dues widgets when the year's only event is %s", async (status) => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: true } });
    dbMock.query.campYears.findFirst.mockResolvedValue({ year: 2026 });
    resolveEventScope.mockResolvedValue({ status: "event", event: { id: "event-a", status } });

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(dbMock.query.legacyCampYearDetails.findFirst).not.toHaveBeenCalled();
    expect(dbMock.select).not.toHaveBeenCalled();
    expect((await res.json()).dues.widgets).toEqual([]);
  });

  it("reads no dues widgets without an active camp year, never the clock year", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: true } });
    dbMock.query.campYears.findFirst.mockResolvedValue(undefined);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    const body = await res.json();
    expect(resolveEventScope).not.toHaveBeenCalled();
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(body.dues.widgets).toEqual([]);
  });

  it("reads no dues widgets when the year has several events", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: true } });
    dbMock.query.campYears.findFirst.mockResolvedValue({ year: 2026 });
    resolveEventScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [] });

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    const body = await res.json();
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(body.dues.widgets).toEqual([]);
  });

  it("omits dues widgets when the dues feature is disabled", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({ featureFlags: { dues: false } });

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    const body = await res.json();
    expect(body.dues).toEqual({ accountId: null, widgets: [] });
    expect(dbMock.select).not.toHaveBeenCalled();
  });
});
