import { beforeEach, describe, expect, it, vi } from "vitest";

const validate = vi.fn();
const requireFinance = vi.fn();
const getCatalog = vi.fn();
const updateCatalog = vi.fn();
const getWidgets = vi.fn();
const updateWidget = vi.fn();
const activeYear = vi.fn();
const resolveScope = vi.fn();
const assertWritable = vi.fn();
const widgetRows = vi.fn();
// The archived-event check (ADR-128/132): delete/toggle read the widget's event_id from dbAdmin.
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: assertWritable }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: () => ({ limit: widgetRows }) }) }) },
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
// Unscoped reads resolve the configured active camp year (ADR-132); the scope rules are covered in
// finance-config-scope.test.ts.
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScope,
}));
vi.mock("@playa-os/portal-data/payments/admin", () => ({ requireFinanceProfile: requireFinance }));
vi.mock("@playa-os/portal-data/settings/givebutter-catalog-admin", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/settings/givebutter-catalog-admin")>(
    "@playa-os/portal-data/settings/givebutter-catalog-admin",
  )),
  getAdminGivebutterCatalog: getCatalog,
  updateAdminGivebutterCatalog: updateCatalog,
}));
vi.mock("@playa-os/portal-data/settings/givebutter-widgets-admin", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/settings/givebutter-widgets-admin")>(
    "@playa-os/portal-data/settings/givebutter-widgets-admin",
  )),
  getAdminWidgets: getWidgets,
  updateAdminWidget: updateWidget,
}));

const { givebutterCatalogAdminRouter } = await import("../givebutter-catalog-admin");
const { givebutterWidgetsAdminRouter } = await import("../givebutter-widgets-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { SettingsError } = await import("@playa-os/portal-data/settings/admin");
const { EventReadOnlyError, ForbiddenError } = await import("@playa-os/portal-infra/errors");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
givebutterCatalogAdminRouter.onError(errorHandler);
givebutterWidgetsAdminRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const WIDGET_ID = "22222222-2222-4222-8222-222222222222";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const catalog = { campaigns: [], items: [], activeTier: null };

function call(router: typeof givebutterCatalogAdminRouter, path: string, body?: unknown, h = headers) {
  return router.request(
    path,
    body === undefined ? { headers: h } : { method: "POST", headers: h, body: JSON.stringify(body) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validate.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["dues:read", "dues:write"], plan: "free" });
  requireFinance.mockResolvedValue(undefined);
  activeYear.mockResolvedValue({ year: 2030 });
  resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  getCatalog.mockResolvedValue(catalog);
  updateCatalog.mockResolvedValue({ campaigns: 1, items: 2 });
  getWidgets.mockResolvedValue({ year: 2030, widgets: [] });
  updateWidget.mockResolvedValue({ success: true });
  assertWritable.mockReset().mockResolvedValue(undefined);
  widgetRows.mockReset().mockResolvedValue([{ eventId: null }]);
});

describe("Givebutter catalog admin routes", () => {
  it("reads the catalog for the key's camp after the finance check", async () => {
    const res = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(catalog);
    expect(requireFinance).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID);
    expect(getCatalog).toHaveBeenCalledWith(ORG, { year: 2030 });
  });

  it("returns 403 to an admin without the finance role and never touches the catalog", async () => {
    requireFinance.mockRejectedValue(new ForbiddenError("Finance role required"));
    const res = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", { action: "sync" });
    expect(res.status).toBe(403);
    expect(updateCatalog).not.toHaveBeenCalled();
  });

  it("rejects ordinary members and a key without dues scopes", async () => {
    asMember();
    expect((await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog")).status).toBe(403);
    asAdmin();
    validate.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["dues:read"], plan: "free" });
    expect((await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", { action: "sync" })).status).toBe(
      403,
    );
    expect(updateCatalog).not.toHaveBeenCalled();
  });

  it("only accepts base_dues as the active tier and validates the body before running", async () => {
    const bad = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", {
      action: "set_active_tier",
      tier: "base",
      campaignId: 1,
      itemId: 2,
    });
    expect(bad.status).toBe(400);
    expect(updateCatalog).not.toHaveBeenCalled();

    const payload = { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 };
    const ok = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", payload);
    expect(ok.status).toBe(200);
    expect(updateCatalog).toHaveBeenCalledWith(ORG, payload, { year: 2030 });
  });

  it("maps settings conflicts to 409 and missing rows to 404", async () => {
    updateCatalog.mockRejectedValueOnce(new SettingsError("conflict", "Base Dues campaign is not active"));
    const conflict = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", { action: "sync" });
    expect(conflict.status).toBe(409);
    getCatalog.mockRejectedValueOnce(new SettingsError("not_found", "Catalog missing"));
    expect((await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog")).status).toBe(404);
  });
});

describe("Givebutter widgets admin routes", () => {
  it("reads and writes widgets for the key's camp only", async () => {
    const read = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets");
    expect(read.status).toBe(200);
    expect(getWidgets).toHaveBeenCalledWith(ORG, { year: 2030 });

    const payload = { action: "toggle", id: WIDGET_ID, isActive: false };
    const write = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", payload);
    expect(write.status).toBe(200);
    expect(updateWidget).toHaveBeenCalledWith(ORG, payload, undefined);
  });

  it("rejects a tier key that does not belong to the category and injected fields", async () => {
    for (const body of [
      { action: "upsert", category: "dues", tierKey: "30", widgetId: "abc", label: null },
      { action: "toggle", id: WIDGET_ID, isActive: true, orgId: ORG },
    ]) {
      expect((await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body)).status).toBe(400);
    }
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it("requires the finance role and maps a missing widget to 404", async () => {
    requireFinance.mockRejectedValueOnce(new ForbiddenError("Finance role required"));
    expect((await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets")).status).toBe(403);
    expect(getWidgets).not.toHaveBeenCalled();

    updateWidget.mockRejectedValueOnce(new SettingsError("not_found", "Widget not found"));
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", {
      action: "delete",
      id: WIDGET_ID,
    });
    expect(res.status).toBe(404);
  });
});

describe("archived events are read-only on finance config (ADR-128/132)", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";
  const event = { id: EVENT_ID, name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: null };
  const upsert = { action: "upsert", category: "dues", tierKey: "base", widgetId: "abc123", label: null };
  const setTier = { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 };

  /** The event resolves (the payment resolver never refuses it) and its row check refuses. */
  function archive() {
    resolveScope.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
    assertWritable.mockRejectedValue(new EventReadOnlyError(EVENT_ID));
  }

  it("refuses a widget upsert into an archived event with 403 EVENT_READ_ONLY", async () => {
    // Arrange
    archive();
    const body = { ...upsert, eventId: EVENT_ID };

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(assertWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_ID);
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it.each([
    { action: "delete", id: WIDGET_ID },
    { action: "toggle", id: WIDGET_ID, isActive: false },
  ])("refuses a widget $action on an archived event's widget with 403 EVENT_READ_ONLY", async (body) => {
    // Arrange
    widgetRows.mockResolvedValue([{ eventId: EVENT_ID }]);
    assertWritable.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(assertWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_ID);
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it("toggles a published event's widget", async () => {
    // Arrange
    widgetRows.mockResolvedValue([{ eventId: EVENT_ID }]);
    const body = { action: "toggle", id: WIDGET_ID, isActive: true };

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body);

    // Assert
    expect(res.status).toBe(200);
    expect(updateWidget).toHaveBeenCalledWith(ORG, body, undefined);
  });

  it("leaves a missing widget to the operation's own 404", async () => {
    // Arrange
    widgetRows.mockResolvedValue([]);
    updateWidget.mockRejectedValueOnce(new SettingsError("not_found", "Widget not found"));

    const body = { action: "delete", id: WIDGET_ID };

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body);

    // Assert
    expect(res.status).toBe(404);
    expect(assertWritable).not.toHaveBeenCalled();
  });

  it("refuses set_active_tier on an archived event with 403 EVENT_READ_ONLY", async () => {
    // Arrange
    archive();
    const body = { ...setTier, eventId: EVENT_ID };

    // Act
    const res = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", body);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(updateCatalog).not.toHaveBeenCalled();
  });

  it("maps the Base Dues tier on a published event", async () => {
    // Arrange
    resolveScope.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });
    const body = { ...setTier, eventId: EVENT_ID };

    // Act
    const res = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", body);

    // Assert
    expect(res.status).toBe(200);
    expect(updateCatalog).toHaveBeenCalledWith(ORG, body, { year: 2030, eventId: EVENT_ID });
  });

  it("keeps the org-wide catalog sync open: it has no event to check", async () => {
    // Arrange
    assertWritable.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const res = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", { action: "sync" });

    // Assert
    expect(res.status).toBe(200);
    expect(assertWritable).not.toHaveBeenCalled();
  });
});
