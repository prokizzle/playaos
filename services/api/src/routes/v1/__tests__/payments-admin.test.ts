import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const { summaryMock, exportMock, pageMock, activeYearMock, resolveScopeMock, writableMock, tierRowsMock } = vi.hoisted(
  () => ({
    summaryMock: vi.fn(),
    exportMock: vi.fn(),
    pageMock: vi.fn(),
    activeYearMock: vi.fn(),
    resolveScopeMock: vi.fn(),
    writableMock: vi.fn(),
    tierRowsMock: vi.fn(),
  }),
);
// The archived-event check (ADR-128/132): assign_fee reads its fee tier's event_id from dbAdmin.
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: writableMock }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: () => ({ limit: tierRowsMock }) }) }) },
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYearMock }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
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
const { EventReadOnlyError, ForbiddenError } = await import("@playa-os/portal-infra/errors");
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
  activeYearMock.mockReset();
  activeYearMock.mockResolvedValue({ year: 2027 });
  resolveScopeMock.mockReset();
  resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  writableMock.mockReset().mockResolvedValue(undefined);
  tierRowsMock.mockReset().mockResolvedValue([{ eventId: null }]);
});
describe("finance operations", () => {
  it("permits a finance-capable member using their acting identity", async () => {
    expect((await request()).status).toBe(200);
    expect(financeMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, body, { year: 2027 });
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

describe("event-scoped finance operations (ADR-132)", () => {
  const member = "33333333-3333-4333-8333-333333333333";
  const tier = "44444444-4444-4444-8444-444444444444";

  it("records a manual payment against an explicit event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await request({ ...body, eventId: EVENT_ID })).status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith({ orgId, year: undefined, eventId: EVENT_ID });
    expect(updateMock).toHaveBeenCalledWith(
      orgId,
      SELF_PROFILE_ID,
      { ...body, eventId: EVENT_ID },
      { year: 2027, eventId: EVENT_ID },
    );
  });

  it("resolves a year-only manual payment to that year's single event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await request({ ...body, year: 2027 })).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, expect.anything(), {
      year: 2027,
      eventId: EVENT_ID,
    });
  });

  it("answers 409 EVENT_REQUIRED for a year with several events, before any write", async () => {
    resolveScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [event, { ...event, id: tier }],
    });
    const response = await request({ action: "nudge", memberIds: [member], year: 2027 });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "EVENT_REQUIRED",
      details: { year: 2027, candidates: [{ id: EVENT_ID }, { id: tier }] },
    });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("answers 404 for another org's event and 400 for a year that disagrees with the event", async () => {
    resolveScopeMock.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT_ID });
    expect((await request({ ...body, eventId: EVENT_ID })).status).toBe(404);
    resolveScopeMock.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    expect((await request({ ...body, eventId: EVENT_ID, year: 2026 })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("leaves a fee assignment's scope to its tier unless one is sent", async () => {
    const assign = { action: "assign_fee", memberId: member, feeTierId: tier, feeType: "base" };
    expect((await request(assign)).status).toBe(200);
    expect(updateMock).toHaveBeenLastCalledWith(orgId, SELF_PROFILE_ID, assign, undefined);
    expect(resolveScopeMock).not.toHaveBeenCalled();

    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await request({ ...assign, eventId: EVENT_ID })).status).toBe(200);
    expect(updateMock).toHaveBeenLastCalledWith(orgId, SELF_PROFILE_ID, expect.anything(), {
      year: 2027,
      eventId: EVENT_ID,
    });
  });

  it("refunds an org-wide payment without resolving a scope", async () => {
    expect((await request({ action: "refund", paymentId: member })).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, { action: "refund", paymentId: member }, undefined);
    expect(activeYearMock).not.toHaveBeenCalled();
  });

  it("rejects a scope on a refund", async () => {
    expect((await request({ action: "refund", paymentId: member, eventId: EVENT_ID })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
});
describe("finance operations on an archived event (ADR-128/132)", () => {
  const member = "33333333-3333-4333-8333-333333333333";
  const tier = "44444444-4444-4444-8444-444444444444";
  const payment = "55555555-5555-4555-8555-555555555555";
  const refundEvent = "66666666-6666-4666-8666-666666666666";

  /** The event resolves (the payment resolver never refuses it) and its row check refuses. */
  function archive() {
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
    writableMock.mockRejectedValue(new EventReadOnlyError(EVENT_ID));
  }

  it("refuses assign_fee for an archived event's fee tier with 403 EVENT_READ_ONLY, before any write", async () => {
    // Arrange
    archive();
    tierRowsMock.mockResolvedValue([{ eventId: EVENT_ID }]);

    // Act
    const res = await request({ action: "assign_fee", memberId: member, feeTierId: tier, feeType: "base" });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(writableMock).toHaveBeenCalledWith(expect.anything(), orgId, EVENT_ID);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("assigns a published event's fee tier", async () => {
    // Arrange
    tierRowsMock.mockResolvedValue([{ eventId: EVENT_ID }]);
    const assign = { action: "assign_fee", memberId: member, feeTierId: tier, feeType: "base" };

    // Act
    const res = await request(assign);

    // Assert
    expect(res.status).toBe(200);
    expect(writableMock).toHaveBeenCalledWith(expect.anything(), orgId, EVENT_ID);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, assign, undefined);
  });

  it("refuses a nudge to an archived event with 403 EVENT_READ_ONLY, before any send", async () => {
    // Arrange
    archive();

    // Act
    const res = await request({ action: "nudge", memberIds: [member], eventId: EVENT_ID });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("refuses a nudge for a year whose events are all archived with 403, not 409 (playa-0i3qp.11.2.42)", async () => {
    // Arrange
    const other = { ...event, id: "99999999-9999-4999-8999-999999999999", status: "archived" };
    resolveScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "archived" }, other],
    });

    // Act
    const res = await request({ action: "nudge", memberIds: [member], year: 2027 });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("keeps a manual payment's year resolution on read access: archived events stay candidates", async () => {
    // Arrange
    const other = { ...event, id: "99999999-9999-4999-8999-999999999999", status: "archived" };
    resolveScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "archived" }, other],
    });

    // Act
    const res = await request({ ...body, year: 2027 });

    // Assert: reconciliation asks which event, archived ones included, as before.
    expect(res.status).toBe(409);
    const json = (await res.json()) as { code: string; details: { candidates: { id: string }[] } };
    expect(json.code).toBe("EVENT_REQUIRED");
    expect(json.details.candidates.map((c) => c.id)).toEqual([EVENT_ID, other.id]);
  });

  it("nudges a published event's participants", async () => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });
    const nudge = { action: "nudge", memberIds: [member], eventId: EVENT_ID };

    // Act
    const res = await request(nudge);

    // Assert
    expect(res.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, nudge, { year: 2027, eventId: EVENT_ID });
  });

  it("still records a manual payment against an archived event: reconciliation stays open", async () => {
    // Arrange
    archive();
    const manual = { ...body, eventId: EVENT_ID };

    // Act
    const res = await request(manual);

    // Assert
    expect(res.status).toBe(200);
    expect(writableMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, manual, { year: 2027, eventId: EVENT_ID });
  });

  it.each([
    { action: "refund", paymentId: payment },
    { action: "link_refund", refundEventId: refundEvent, paymentId: payment },
  ])("still runs $action while an event is archived: reconciliation stays open", async (operation) => {
    // Arrange
    archive();

    // Act
    const res = await request(operation);

    // Assert
    expect(res.status).toBe(200);
    expect(writableMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, operation, undefined);
  });
});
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
