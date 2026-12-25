/**
 * ADR-132 scope on the ADR-129 finance configuration surfaces: camp-settings fee tiers, Givebutter
 * widgets and the Base Dues catalog mapping. Each resolves `eventId`/`year` (default: the
 * configured active camp year) after authorization and hands the resolved scope to portal-data.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  key: vi.fn(),
  activeYear: vi.fn(),
  resolve: vi.fn(),
  finance: vi.fn(),
  settingsRead: vi.fn(),
  settingsWrite: vi.fn(),
  widgetsRead: vi.fn(),
  widgetsWrite: vi.fn(),
  catalogRead: vi.fn(),
  catalogWrite: vi.fn(),
  writable: vi.fn(),
  widgetRows: vi.fn(),
}));
// The archived-event check (ADR-128/132) is covered in givebutter-admin and camp-settings-admin tests.
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: m.writable }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: () => ({ limit: m.widgetRows }) }) }) },
}));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolve,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/payments/admin", () => ({ requireFinanceProfile: m.finance }));
vi.mock("@playa-os/portal-data/settings/admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/admin")),
  getAdminCampSettings: m.settingsRead,
  updateAdminCampSettings: m.settingsWrite,
}));
vi.mock("@playa-os/portal-data/settings/givebutter-widgets-admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/givebutter-widgets-admin")),
  getAdminWidgets: m.widgetsRead,
  updateAdminWidget: m.widgetsWrite,
}));
vi.mock("@playa-os/portal-data/settings/givebutter-catalog-admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/givebutter-catalog-admin")),
  getAdminGivebutterCatalog: m.catalogRead,
  updateAdminGivebutterCatalog: m.catalogWrite,
}));

const { campSettingsAdminRouter } = await import("../camp-settings-admin");
const { givebutterWidgetsAdminRouter } = await import("../givebutter-widgets-admin");
const { givebutterCatalogAdminRouter } = await import("../givebutter-catalog-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
for (const router of [campSettingsAdminRouter, givebutterWidgetsAdminRouter, givebutterCatalogAdminRouter]) {
  router.onError(errorHandler);
}

const orgId = "org-a";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_EVENT_ID = "33333333-3333-4333-8333-333333333333";
const TIER_ID = "44444444-4444-4444-8444-444444444444";
const event = { id: EVENT_ID, name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: null };
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };

type Router = typeof campSettingsAdminRouter;
const get = (router: Router, path: string) => router.request(path, { headers });
const post = (router: Router, path: string, body: unknown) =>
  router.request(path, { method: "POST", headers, body: JSON.stringify(body) });

const feeTier = { action: "fee_tier", id: TIER_ID, displayName: "RV 30A", amount: 250 };
const widget = { action: "upsert", category: "dues", tierKey: "base", widgetId: "abc123", label: null };
const setTier = { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 };

/** Each scoped surface: how to read it, how to write a scoped op, and the portal-data spies. */
const surfaces = [
  {
    name: "camp settings",
    router: campSettingsAdminRouter,
    path: "/admin/camp-settings",
    write: feeTier,
    read: m.settingsRead,
    writeSpy: m.settingsWrite,
    writeArgs: (body: unknown, scope: unknown) => [orgId, SELF_PROFILE_ID, body, scope],
  },
  {
    name: "Givebutter widgets",
    router: givebutterWidgetsAdminRouter,
    path: "/admin/givebutter-widgets",
    write: widget,
    read: m.widgetsRead,
    writeSpy: m.widgetsWrite,
    writeArgs: (body: unknown, scope: unknown) => [orgId, body, scope],
  },
  {
    name: "Givebutter catalog",
    router: givebutterCatalogAdminRouter,
    path: "/admin/givebutter-catalog",
    write: setTier,
    read: m.catalogRead,
    writeSpy: m.catalogWrite,
    writeArgs: (body: unknown, scope: unknown) => [orgId, body, scope],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({
    orgId,
    keyId: "key",
    scopes: ["org:read", "members:write", "dues:read", "dues:write"],
  });
  m.activeYear.mockResolvedValue({ year: 2030 });
  m.resolve.mockReset();
  m.resolve.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  m.finance.mockResolvedValue(undefined);
  m.writable.mockReset().mockResolvedValue(undefined);
  m.widgetRows.mockReset().mockResolvedValue([{ eventId: null }]);
  for (const spy of [m.settingsRead, m.settingsWrite, m.widgetsRead, m.widgetsWrite, m.catalogRead, m.catalogWrite]) {
    spy.mockResolvedValue({ success: true });
  }
});

describe.each(surfaces)("$name scope (ADR-132)", ({ router, path, write, read, writeSpy, writeArgs }) => {
  it("reads the configured active year when no scope is sent", async () => {
    expect((await get(router, path)).status).toBe(200);
    expect(m.resolve).toHaveBeenCalledWith({ orgId, year: 2030, eventId: undefined });
    expect(read).toHaveBeenCalledWith(orgId, { year: 2030 });
  });

  it("reads an explicit event", async () => {
    m.resolve.mockResolvedValue({ status: "event", event });
    expect((await get(router, `${path}?eventId=${EVENT_ID}`)).status).toBe(200);
    expect(read).toHaveBeenCalledWith(orgId, { year: 2030, eventId: EVENT_ID });
    expect(m.activeYear).not.toHaveBeenCalled();
  });

  it("reads a year's single event when only the year is sent", async () => {
    m.resolve.mockResolvedValue({ status: "event", event });
    expect((await get(router, `${path}?year=2030`)).status).toBe(200);
    expect(read).toHaveBeenCalledWith(orgId, { year: 2030, eventId: EVENT_ID });
  });

  it("writes into an explicit event", async () => {
    m.resolve.mockResolvedValue({ status: "event", event });
    const body = { ...write, eventId: EVENT_ID };
    expect((await post(router, path, body)).status).toBe(200);
    expect(writeSpy).toHaveBeenCalledWith(...writeArgs(body, { year: 2030, eventId: EVENT_ID }));
  });

  it("answers 409 EVENT_REQUIRED for a year with several events, before any read or write", async () => {
    m.resolve.mockResolvedValue({
      status: "event_required",
      year: 2030,
      candidates: [event, { ...event, id: OTHER_EVENT_ID }],
    });
    const read409 = await get(router, `${path}?year=2030`);
    expect(read409.status).toBe(409);
    expect(await read409.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2030 } });
    expect((await post(router, path, { ...write, year: 2030 })).status).toBe(409);
    expect(read).not.toHaveBeenCalled();
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it("answers 404 for another org's event and 400 for a year that disagrees with it", async () => {
    m.resolve.mockResolvedValueOnce({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    expect((await post(router, path, { ...write, eventId: OTHER_EVENT_ID })).status).toBe(404);
    m.resolve.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2029 });
    expect((await get(router, `${path}?eventId=${EVENT_ID}&year=2029`)).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it("answers 400 when no camp year is configured and no scope is sent", async () => {
    m.activeYear.mockResolvedValue(null);
    expect((await get(router, path)).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("unscoped operations on scoped surfaces", () => {
  it("keeps slot limits organization-wide", async () => {
    const body = { action: "slot_limits", limits: { rv: 3 } };
    expect((await post(campSettingsAdminRouter, "/admin/camp-settings", body)).status).toBe(200);
    expect(m.settingsWrite).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, body, undefined);
    expect(m.resolve).not.toHaveBeenCalled();
  });

  it("toggles a widget by id without resolving a scope", async () => {
    const body = { action: "toggle", id: TIER_ID, isActive: false };
    expect((await post(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body)).status).toBe(200);
    expect(m.widgetsWrite).toHaveBeenCalledWith(orgId, body, undefined);
    expect(m.resolve).not.toHaveBeenCalled();
  });

  it("syncs the org-wide catalog without resolving a scope", async () => {
    expect((await post(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", { action: "sync" })).status).toBe(
      200,
    );
    expect(m.catalogWrite).toHaveBeenCalledWith(orgId, { action: "sync" }, undefined);
    expect(m.resolve).not.toHaveBeenCalled();
  });
});
