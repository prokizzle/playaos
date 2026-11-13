import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveScopeMock } = vi.hoisted(() => ({ resolveScopeMock: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2026 }),
}));
const validateApiKeyMock = vi.fn();
const listScholarshipsMock = vi.fn();
const getScholarshipByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listScholarships: listScholarshipsMock,
    getScholarshipById: getScholarshipByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/payments/admin", async () => ({
  requireFinanceProfile: async (_orgId: string, _profileId: string) => {
    const { getMemberProfileForSupabaseUserMock } = await import("./member-token-helpers");
    // Mirrors the production predicate: an active profile with the explicit `finance` or
    // `super_admin` admin role. A plain `admin` role is not enough (D9).
    const profile = await getMemberProfileForSupabaseUserMock();
    const roles: string[] = profile?.adminRoles ?? [];
    if (profile?.status !== "active" || !(roles.includes("finance") || roles.includes("super_admin"))) {
      const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
      throw new ForbiddenError("Finance role required");
    }
  },
}));

const createScholarshipMock = vi.fn();
const updateScholarshipStatusMock = vi.fn();
const deleteScholarshipMock = vi.fn();
vi.mock("@playa-os/portal-data/scholarships/write", () => ({
  createScholarship: (...args: unknown[]) => createScholarshipMock(...args),
  updateScholarshipStatus: (...args: unknown[]) => updateScholarshipStatusMock(...args),
  deleteScholarship: (...args: unknown[]) => deleteScholarshipMock(...args),
}));

const { scholarshipsRouter } = await import("../scholarships");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, getMemberProfileForSupabaseUserMock, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } =
  await import("./member-token-helpers");

/** An admin holding the explicit `finance` admin role — the only callers allowed to write. */
function asFinance() {
  const header = asAdmin();
  getMemberProfileForSupabaseUserMock.mockResolvedValue({
    id: SELF_PROFILE_ID,
    role: "admin",
    status: "active",
    adminRoles: ["finance"],
  });
  return header;
}

scholarshipsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const SCHOLARSHIP_ID = "33333333-3333-4333-8333-333333333333";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function scholarshipRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SCHOLARSHIP_ID,
    orgId: ORG,
    userId: "44444444-4444-4444-8444-444444444444",
    year: 2026,
    promoCode: "CAMP50",
    discountAmount: "50.00",
    reason: null,
    status: "assigned",
    usedAt: null,
    discountCodeId: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["scholarships:read"],
    plan: "free",
  });
});

describe("GET /scholarships", () => {
  it("lists scholarships and returns money as a string", async () => {
    listScholarshipsMock.mockResolvedValueOnce([scholarshipRow()]);
    const res = await scholarshipsRouter.request("/scholarships?status=assigned", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ discountAmount: string }> };
    expect(body.data[0].discountAmount).toBe("50.00");
    expect(listScholarshipsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ status: "assigned", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks scholarships:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await scholarshipsRouter.request("/scholarships", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /scholarships/:id", () => {
  it("returns a scholarship scoped to the key's org", async () => {
    getScholarshipByIdMock.mockResolvedValueOnce(scholarshipRow());
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; orgId: string; discountAmount: string };
    expect(body.id).toBe(SCHOLARSHIP_ID);
    expect(body.orgId).toBe(ORG);
    expect(body.discountAmount).toBe("50.00");
    expect(getScholarshipByIdMock).toHaveBeenCalledWith(SCHOLARSHIP_ID, ORG, { hideDraftEvents: false });
  });

  // playa-0i3qp.11.138: a draft event's row is the unknown id's 404 for a member, before the owner check.
  it("hides a draft event's scholarship from a member", async () => {
    getScholarshipByIdMock.mockResolvedValueOnce(undefined);
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(404);
    expect(getScholarshipByIdMock).toHaveBeenCalledWith(SCHOLARSHIP_ID, ORG, { hideDraftEvents: true });
  });

  it("returns 404 when the scholarship isn't in the org", async () => {
    getScholarshipByIdMock.mockResolvedValueOnce(undefined);
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("member scoping (PLA-1195)", () => {
  it.each(["/scholarships", `/scholarships/${SCHOLARSHIP_ID}`])(
    "GET %s returns 401 with an org key but no member token",
    async (path) => {
      const res = await scholarshipsRouter.request(path, { headers: ORG_KEY_ONLY });
      expect(res.status).toBe(401);
      expect(listScholarshipsMock).not.toHaveBeenCalled();
      expect(getScholarshipByIdMock).not.toHaveBeenCalled();
    },
  );

  it("pins a non-admin member's list to their own rows", async () => {
    listScholarshipsMock.mockResolvedValue([]);
    await scholarshipsRouter.request("/scholarships", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listScholarshipsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member filters by someone else", async () => {
    const res = await scholarshipsRouter.request(`/scholarships?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listScholarshipsMock).not.toHaveBeenCalled();
  });

  it("returns 404 when a non-admin member fetches someone else's row, 200 for their own", async () => {
    getScholarshipByIdMock.mockResolvedValueOnce(scholarshipRow({ userId: OTHER_PROFILE_ID }));
    const foreign = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(foreign.status).toBe(404);

    getScholarshipByIdMock.mockResolvedValueOnce(scholarshipRow({ userId: SELF_PROFILE_ID }));
    const own = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
  });

  it("lets an admin list the whole camp (no userId filter)", async () => {
    listScholarshipsMock.mockResolvedValue([]);
    await scholarshipsRouter.request("/scholarships", { headers: AUTH_HEADER });
    expect(listScholarshipsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: undefined }));
  });
});

describe("scholarship writes (PLA-1266)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "k",
      scopes: ["scholarships:read", "scholarships:write"],
      plan: "free",
    });
  });

  it("POST /scholarships creates a scholarship", async () => {
    createScholarshipMock.mockResolvedValue({ ok: true, value: { id: SCHOLARSHIP_ID } });
    getScholarshipByIdMock.mockResolvedValue(scholarshipRow());
    const res = await scholarshipsRouter.request("/scholarships", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asFinance(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "44444444-4444-4444-8444-444444444444", promoCode: "CAMP50", discountAmount: 50 }),
    });
    expect(res.status).toBe(201);
  });

  it("POST returns 409 on a duplicate promo code", async () => {
    createScholarshipMock.mockResolvedValue({ ok: false, code: "conflict", error: "duplicate" });
    const res = await scholarshipsRouter.request("/scholarships", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asFinance(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "44444444-4444-4444-8444-444444444444", promoCode: "CAMP50", discountAmount: 50 }),
    });
    expect(res.status).toBe(409);
  });

  it("POST returns 403 for a non-admin member", async () => {
    const res = await scholarshipsRouter.request("/scholarships", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "44444444-4444-4444-8444-444444444444", promoCode: "CAMP50", discountAmount: 50 }),
    });
    expect(res.status).toBe(403);
  });

  it("POST returns 403 for a plain admin without the finance role", async () => {
    const res = await scholarshipsRouter.request("/scholarships", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "44444444-4444-4444-8444-444444444444", promoCode: "CAMP50", discountAmount: 50 }),
    });
    expect(res.status).toBe(403);
    expect(createScholarshipMock).not.toHaveBeenCalled();
  });

  it("PATCH /scholarships/{id} updates the status", async () => {
    updateScholarshipStatusMock.mockResolvedValue({ ok: true, value: { id: SCHOLARSHIP_ID } });
    getScholarshipByIdMock.mockResolvedValue(scholarshipRow({ status: "used" }));
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asFinance(), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "used" }),
    });
    expect(res.status).toBe(200);
  });

  it("PATCH returns 409 on an invalid transition", async () => {
    updateScholarshipStatusMock.mockResolvedValue({ ok: false, code: "conflict", error: "Invalid transition" });
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asFinance(), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "used" }),
    });
    expect(res.status).toBe(409);
  });

  it("DELETE /scholarships/{id} deletes", async () => {
    deleteScholarshipMock.mockResolvedValue({ ok: true, value: { id: SCHOLARSHIP_ID } });
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asFinance() },
    });
    expect(res.status).toBe(200);
  });

  it("DELETE returns 404 when missing", async () => {
    deleteScholarshipMock.mockResolvedValue({ ok: false, code: "not_found", error: "not found" });
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asFinance() },
    });
    expect(res.status).toBe(404);
  });
});

describe("archived events are read-only (ADR-132, playa-0i3qp.11.2.58)", () => {
  const ARCHIVED = "66666666-6666-4666-8666-666666666666";
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "k",
      scopes: ["scholarships:read", "scholarships:write"],
      plan: "free",
    });
  });

  async function expectReadOnly(res: Response) {
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: ARCHIVED } });
  }

  it("answers 403 EVENT_READ_ONLY on create, status change and delete", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    createScholarshipMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));
    updateScholarshipStatusMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));
    deleteScholarshipMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));

    await expectReadOnly(
      await scholarshipsRouter.request("/scholarships", {
        method: "POST",
        headers: { ...ORG_KEY_ONLY, ...asFinance(), "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "44444444-4444-4444-8444-444444444444",
          promoCode: "CAMP50",
          discountAmount: 50,
        }),
      }),
    );
    await expectReadOnly(
      await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
        method: "PATCH",
        headers: { ...ORG_KEY_ONLY, ...asFinance(), "Content-Type": "application/json" },
        body: JSON.stringify({ status: "expired" }),
      }),
    );
    await expectReadOnly(
      await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, {
        method: "DELETE",
        headers: { ...ORG_KEY_ONLY, ...asFinance() },
      }),
    );
  });
});
