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
// The routes no longer pre-check archived events on dbAdmin (playa-0i3qp.11.2.42); these mocks keep any stray call inert.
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
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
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
  const routes = [
    ["widget upsert", () => givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", upsert, updateWidget],
    ["set_active_tier", () => givebutterCatalogAdminRouter, "/admin/givebutter-catalog", setTier, updateCatalog],
  ] as const;

  it.each(routes)(
    "refuses a %s on an archived event with 403 EVENT_READ_ONLY, before the writer",
    async (_name, router, path, operation, writer) => {
      // Arrange: write access refuses it in the resolver (playa-0i3qp.11.2.42).
      resolveScope.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });

      // Act
      const res = await call(router(), path, { ...operation, eventId: EVENT_ID });

      // Assert
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
      expect(writer).not.toHaveBeenCalled();
    },
  );

  it.each(routes)(
    "refuses a %s for a year whose events are all archived with 403, not 409",
    async (_name, router, path, operation, writer) => {
      // Arrange
      const other = { ...event, id: "44444444-4444-4444-8444-444444444444", status: "archived" };
      resolveScope.mockResolvedValue({
        status: "event_required",
        year: 2030,
        candidates: [{ ...event, status: "archived" }, other],
      });

      // Act
      const res = await call(router(), path, { ...operation, year: 2030 });

      // Assert
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(writer).not.toHaveBeenCalled();
    },
  );

  it.each(routes)(
    "lists only writable events in the 409 for a %s in a mixed year",
    async (_name, router, path, operation, writer) => {
      // Arrange
      const writableA = { ...event, id: "55555555-5555-4555-8555-555555555555", status: "published" };
      const writableB = { ...event, id: "66666666-6666-4666-8666-666666666666", status: "draft" };
      resolveScope.mockResolvedValue({
        status: "event_required",
        year: 2030,
        candidates: [{ ...event, status: "archived" }, writableA, writableB],
      });

      // Act
      const res = await call(router(), path, { ...operation, year: 2030 });

      // Assert
      expect(res.status).toBe(409);
      const body = (await res.json()) as { code: string; details: { candidates: { id: string }[] } };
      expect(body.code).toBe("EVENT_REQUIRED");
      expect(body.details.candidates.map((c) => c.id)).toEqual([writableA.id, writableB.id]);
      expect(writer).not.toHaveBeenCalled();
    },
  );

  it.each([
    { action: "delete", id: WIDGET_ID },
    { action: "toggle", id: WIDGET_ID, isActive: false },
  ])("maps the writer's in-transaction refusal of a widget $action to 403 EVENT_READ_ONLY", async (body) => {
    // Arrange: delete and toggle check the widget's own event inside `updateAdminWidget`.
    updateWidget.mockRejectedValueOnce(new EventReadOnlyError(EVENT_ID));

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
  });

  it("toggles a published event's widget", async () => {
    // Arrange
    const body = { action: "toggle", id: WIDGET_ID, isActive: true };

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", body);

    // Assert
    expect(res.status).toBe(200);
    expect(updateWidget).toHaveBeenCalledWith(ORG, body, undefined);
  });

  it("maps a missing widget to 404", async () => {
    // Arrange
    updateWidget.mockRejectedValueOnce(new SettingsError("not_found", "Widget not found"));

    // Act
    const res = await call(givebutterWidgetsAdminRouter, "/admin/givebutter-widgets", {
      action: "delete",
      id: WIDGET_ID,
    });

    // Assert
    expect(res.status).toBe(404);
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

  it("keeps the org-wide catalog sync open: it resolves no scope", async () => {
    // Act
    const res = await call(givebutterCatalogAdminRouter, "/admin/givebutter-catalog", { action: "sync" });

    // Assert
    expect(res.status).toBe(200);
    expect(resolveScope).not.toHaveBeenCalled();
    expect(updateCatalog).toHaveBeenCalledWith(ORG, { action: "sync" }, undefined);
  });
});
