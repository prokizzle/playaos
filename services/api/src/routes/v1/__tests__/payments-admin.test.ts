import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const { summaryMock, exportMock, pageMock, activeYearMock, resolveScopeMock } = vi.hoisted(() => ({
  summaryMock: vi.fn(),
  exportMock: vi.fn(),
  pageMock: vi.fn(),
  activeYearMock: vi.fn(),
  resolveScopeMock: vi.fn(),
}));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: activeYearMock }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
}));
vi.mock("@playa-os/portal-data/payments/admin-pages", () => ({ getAdminPaymentsPage: pageMock }));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const financeMock = vi.fn();
vi.mock("@playa-os/portal-data/payments/admin", () => ({
  applyAdminPaymentOperation: updateMock,
  requireFinanceProfile: financeMock,
  getUnmatchedRefunds: vi.fn(),
  getMemberPayments: vi.fn(),
  getAdminPaymentSummary: summaryMock,
  exportMonarchPayments: exportMock,
}));
const { paymentsAdminRouter: router } = await import("../payments-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
router.onError(errorHandler);
const orgId = "11111111-1111-4111-8111-111111111111";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const body = { action: "manual_payment", payerId: SELF_PROFILE_ID, amount: 100, method: "cash" };
const request = (data: unknown = body, h: Record<string, string> = headers) =>
  router.request("/admin/payments/operations", { method: "POST", headers: h, body: JSON.stringify(data) });
beforeEach(() => {
  vi.clearAllMocks();
  financeMock.mockReset();
  updateMock.mockReset();
  asMember();
  financeMock.mockResolvedValue(undefined);
  updateMock.mockResolvedValue({ success: true });
  validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:write"], plan: "free" });
});
describe("finance operations", () => {
  it("permits a finance-capable member using their acting identity", async () => {
    expect((await request()).status).toBe(200);
    expect(financeMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, body);
  });
  it("denies callers without finance capability", async () => {
    financeMock.mockRejectedValue(new ForbiddenError("Finance role required"));
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("rejects missing session", async () => {
    expect(
      (await request(body, { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" })).status,
    ).toBe(401);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("rejects nonpositive money before writes", async () => {
    expect((await request({ ...body, amount: -1 })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:read"], plan: "free" });
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const event = { id: EVENT_ID, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };
const get = (path: string) => router.request(path, { headers });
describe("event-scoped finance reads (ADR-132)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:read"], plan: "free" });
    activeYearMock.mockReset();
    activeYearMock.mockResolvedValue({ year: 2027 });
    resolveScopeMock.mockReset();
    resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
    summaryMock.mockReset();
    summaryMock.mockResolvedValue({});
    exportMock.mockReset();
    exportMock.mockResolvedValue({ csv: "" });
    pageMock.mockReset();
    pageMock.mockResolvedValue({});
  });

  it("summary defaults to the configured active year, never the calendar", async () => {
    expect((await get("/admin/payments/summary")).status).toBe(200);
    expect(summaryMock).toHaveBeenCalledWith(orgId, { year: 2027 });
  });

  it("summary reads an explicit event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await get(`/admin/payments/summary?eventId=${EVENT_ID}`)).status).toBe(200);
    expect(summaryMock).toHaveBeenCalledWith(orgId, { year: 2027, eventId: EVENT_ID });
    expect(activeYearMock).not.toHaveBeenCalled();
  });

  it("summary answers 400 when no camp year is configured and no scope is sent", async () => {
    activeYearMock.mockResolvedValue(null);
    const response = await get("/admin/payments/summary");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(summaryMock).not.toHaveBeenCalled();
  });

  it("export passes the date bounds and the annual year separately", async () => {
    expect((await get("/admin/payments/export?year=2026&from=2026-02-01")).status).toBe(200);
    expect(exportMock).toHaveBeenCalledWith(orgId, { year: 2026 }, { from: "2026-02-01", to: undefined });
  });

  it("export reads an event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await get(`/admin/payments/export?eventId=${EVENT_ID}`)).status).toBe(200);
    expect(exportMock).toHaveBeenCalledWith(
      orgId,
      { year: 2027, eventId: EVENT_ID },
      { from: undefined, to: undefined },
    );
  });

  it("page reads an explicit year on the annual path and an event on the event path", async () => {
    expect((await get("/admin/payments/page?year=2026")).status).toBe(200);
    expect(pageMock).toHaveBeenLastCalledWith(orgId, { year: 2026 });
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await get(`/admin/payments/page?eventId=${EVENT_ID}`)).status).toBe(200);
    expect(pageMock).toHaveBeenLastCalledWith(orgId, { year: 2027, eventId: EVENT_ID });
  });

  it.each(["/admin/payments/summary", "/admin/payments/export", "/admin/payments/page"])(
    "%s answers 409 EVENT_REQUIRED when the year matches several events",
    async (path) => {
      resolveScopeMock.mockResolvedValue({
        status: "event_required",
        year: 2027,
        candidates: [event, { ...event, id: orgId }],
      });
      const response = await get(`${path}?year=2027`);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
      for (const read of [summaryMock, exportMock, pageMock]) expect(read).not.toHaveBeenCalled();
    },
  );

  it.each(["/admin/payments/summary", "/admin/payments/export", "/admin/payments/page"])(
    "%s answers 404 for an event outside the organization",
    async (path) => {
      resolveScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
      expect((await get(`${path}?eventId=${EVENT_ID}`)).status).toBe(404);
      for (const read of [summaryMock, exportMock, pageMock]) expect(read).not.toHaveBeenCalled();
    },
  );

  it("checks finance access before resolving any event", async () => {
    financeMock.mockRejectedValue(new ForbiddenError("Finance role required"));
    expect((await get(`/admin/payments/summary?eventId=${EVENT_ID}`)).status).toBe(403);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const response = await get("/admin/payments/page?eventId=not-a-uuid");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { eventId: expect.any(String) } },
    });
  });
});
