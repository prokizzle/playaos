import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  validate: vi.fn(),
  getById: vi.fn(),
  requireFinance: vi.fn(),
  providerCreate: vi.fn(),
  providerUpdate: vi.fn(),
  providerDelete: vi.fn(),
  readProvider: vi.fn(),
  plainCreate: vi.fn(),
  plainUpdate: vi.fn(),
  plainDelete: vi.fn(),
  stats: vi.fn(),
  refresh: vi.fn(),
  page: vi.fn(),
  resolveScope: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveScope,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2030 }),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: m.validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  getScholarshipById: m.getById,
  listScholarships: vi.fn(),
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/payments/admin", () => ({ requireFinanceProfile: m.requireFinance }));
vi.mock("@playa-os/portal-data/payments/admin-pages", () => ({ getAdminScholarshipsPage: m.page }));
vi.mock("@playa-os/portal-data/scholarships/provider-write", () => ({
  createProviderScholarship: m.providerCreate,
  updateProviderScholarshipStatus: m.providerUpdate,
  deleteProviderScholarship: m.providerDelete,
}));
vi.mock("@playa-os/portal-data/scholarships/admin-read", () => ({
  readScholarshipProviderState: m.readProvider,
  getScholarshipStats: m.stats,
  refreshScholarshipProviderState: m.refresh,
}));
vi.mock("@playa-os/portal-data/scholarships/write", () => ({
  createScholarship: m.plainCreate,
  updateScholarshipStatus: m.plainUpdate,
  deleteScholarship: m.plainDelete,
}));

const { scholarshipsRouter } = await import("../scholarships");
const { scholarshipsAdminRouter } = await import("../scholarships-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { ConflictError, EventReadOnlyError, ForbiddenError } = await import("@playa-os/portal-infra/errors");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
scholarshipsRouter.onError(errorHandler);
scholarshipsAdminRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const row = {
  id: ID,
  orgId: ORG,
  userId: USER,
  year: 2030,
  promoCode: "CAMP50",
  discountAmount: "50.00",
  reason: null,
  status: "assigned",
  usedAt: null,
  discountCodeId: "55555555-5555-4555-8555-555555555555",
};
const stats = { totalAssigned: 1, totalUsed: 0, totalExpired: 0, totalAmount: 50, usedAmount: 0 };

function send(path: string, method: string, body?: unknown) {
  return scholarshipsRouter.request(path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.validate.mockResolvedValue({
    orgId: ORG,
    keyId: "key",
    scopes: ["scholarships:read", "scholarships:write"],
    plan: "free",
  });
  m.requireFinance.mockResolvedValue(undefined);
  m.getById.mockResolvedValue(row);
  m.providerCreate.mockResolvedValue(row);
  m.providerUpdate.mockResolvedValue({ ...row, status: "used" });
  m.providerDelete.mockResolvedValue({ id: ID, deleted: true });
  m.plainUpdate.mockResolvedValue({ ok: true, value: { id: ID } });
  m.stats.mockResolvedValue(stats);
  m.refresh.mockResolvedValue({ givebutterActive: true, givebutterUsed: 0 });
  m.resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
});

describe("finance role on scholarship writes", () => {
  it("returns 403 to an admin without the finance role before any write", async () => {
    m.requireFinance.mockRejectedValue(new ForbiddenError("Finance role required"));
    const created = await send("/scholarships", "POST", {
      userId: USER,
      promoCode: "CAMP50",
      discountAmount: 50,
      providerManaged: true,
    });
    expect(created.status).toBe(403);
    expect((await send(`/scholarships/${ID}`, "PATCH", { status: "expired" })).status).toBe(403);
    expect((await send(`/scholarships/${ID}?providerManaged=true`, "DELETE")).status).toBe(403);
    expect(m.requireFinance).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID);
    for (const write of [m.providerCreate, m.providerUpdate, m.providerDelete, m.plainUpdate, m.plainDelete])
      expect(write).not.toHaveBeenCalled();
  });
});

describe("providerManaged writes", () => {
  it("answers 403 EVENT_READ_ONLY when the provider writer refuses an archived event (playa-0i3qp.11.2.58)", async () => {
    const refusal = new EventReadOnlyError("66666666-6666-4666-8666-666666666666");
    m.providerCreate.mockRejectedValue(refusal);
    m.providerUpdate.mockRejectedValue(refusal);
    m.providerDelete.mockRejectedValue(refusal);
    const responses = [
      await send("/scholarships", "POST", {
        userId: USER,
        promoCode: "CAMP50",
        discountAmount: 50,
        providerManaged: true,
      }),
      await send(`/scholarships/${ID}`, "PATCH", { status: "expired", providerManaged: true }),
      await send(`/scholarships/${ID}?providerManaged=true`, "DELETE"),
    ];
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    }
  });

  it("routes a provider-managed create, status change and delete through the Givebutter writer", async () => {
    const body = { userId: USER, promoCode: "CAMP50", discountAmount: 50, providerManaged: true };
    const created = await send("/scholarships", "POST", body);
    expect(created.status).toBe(201);
    const { providerManaged: _providerManaged, ...data } = body;
    expect(m.providerCreate).toHaveBeenCalledWith(ORG, { year: 2030 }, data);
    expect(m.plainCreate).not.toHaveBeenCalled();

    const updated = await send(`/scholarships/${ID}`, "PATCH", { status: "used", providerManaged: true });
    expect(updated.status).toBe(200);
    expect(m.providerUpdate).toHaveBeenCalledWith(ORG, ID, "used");
    expect(m.plainUpdate).not.toHaveBeenCalled();

    const deleted = await send(`/scholarships/${ID}?providerManaged=true`, "DELETE");
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ id: ID, deleted: true });
    expect(m.providerDelete).toHaveBeenCalledWith(ORG, ID);
    expect(m.plainDelete).not.toHaveBeenCalled();
  });

  it("surfaces a provider conflict (no linked Givebutter code) as 409", async () => {
    m.providerUpdate.mockRejectedValue(new ConflictError("Scholarship has no linked Givebutter code"));
    const res = await send(`/scholarships/${ID}`, "PATCH", { status: "expired", providerManaged: true });
    expect(res.status).toBe(409);
  });
});

describe("verifyProvider", () => {
  it("refuses to mark used with 409 while Givebutter has not recorded a redemption", async () => {
    m.readProvider.mockResolvedValue({ givebutterActive: true, givebutterUsed: 0 });
    const res = await send(`/scholarships/${ID}`, "PATCH", { status: "used", verifyProvider: true });
    expect(res.status).toBe(409);
    expect(m.readProvider).toHaveBeenCalledWith(ORG, ID);
    expect(m.plainUpdate).not.toHaveBeenCalled();
  });

  it("marks used once Givebutter shows the code redeemed, and skips the check for other statuses", async () => {
    m.readProvider.mockResolvedValue({ givebutterActive: false, givebutterUsed: 1 });
    expect((await send(`/scholarships/${ID}`, "PATCH", { status: "used", verifyProvider: true })).status).toBe(200);
    expect(m.plainUpdate).toHaveBeenCalledTimes(1);

    m.readProvider.mockClear();
    expect((await send(`/scholarships/${ID}`, "PATCH", { status: "expired", verifyProvider: true })).status).toBe(200);
    expect(m.readProvider).not.toHaveBeenCalled();
  });
});

describe("scholarships admin routes", () => {
  it("serves stats, refresh and the admin page for a finance admin of the key's camp", async () => {
    const statsRes = await scholarshipsAdminRouter.request("/scholarships/stats?year=2030", { headers });
    expect(statsRes.status).toBe(200);
    expect(await statsRes.json()).toEqual(stats);
    expect(m.stats).toHaveBeenCalledWith(ORG, { year: 2030 });

    const refreshed = await scholarshipsAdminRouter.request(`/scholarships/${ID}/refresh`, {
      method: "POST",
      headers,
    });
    expect(refreshed.status).toBe(200);
    expect(m.refresh).toHaveBeenCalledWith(ORG, ID);

    m.page.mockResolvedValue({
      year: 2030,
      scholarships: [],
      availableMembers: [],
      usersWithSucceededPayment: [],
      paymentLookupErrorMessage: null,
      discountsApplied: [],
      stats,
    });
    const page = await scholarshipsAdminRouter.request("/scholarships/admin-page", { headers });
    expect(page.status).toBe(200);
    expect(m.page).toHaveBeenCalledWith(ORG, { year: 2030 });
  });

  it("returns 403 to members and to admins without the finance role", async () => {
    asMember();
    m.requireFinance.mockRejectedValue(new ForbiddenError("Finance role required"));
    expect((await scholarshipsAdminRouter.request("/scholarships/stats", { headers })).status).toBe(403);
    asAdmin();
    expect(
      (await scholarshipsAdminRouter.request(`/scholarships/${ID}/refresh`, { method: "POST", headers })).status,
    ).toBe(403);
    expect(m.refresh).not.toHaveBeenCalled();
    expect(m.stats).not.toHaveBeenCalled();
  });

  it("maps a missing provider configuration to 409 and rejects a non-uuid id", async () => {
    m.refresh.mockRejectedValue(new ConflictError("Givebutter is not configured"));
    expect(
      (await scholarshipsAdminRouter.request(`/scholarships/${ID}/refresh`, { method: "POST", headers })).status,
    ).toBe(409);
    expect(
      (await scholarshipsAdminRouter.request("/scholarships/not-a-uuid/refresh", { method: "POST", headers })).status,
    ).toBe(400);
  });
});
