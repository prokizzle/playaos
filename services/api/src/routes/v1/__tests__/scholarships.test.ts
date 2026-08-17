import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listScholarshipsMock = vi.fn();
const getScholarshipByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listScholarships: listScholarshipsMock,
    getScholarshipById: getScholarshipByIdMock,
  };
});

const { scholarshipsRouter } = await import("../scholarships");
const { errorHandler } = await import("../../../middleware/error-handler");

scholarshipsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const SCHOLARSHIP_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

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
    expect(getScholarshipByIdMock).toHaveBeenCalledWith(SCHOLARSHIP_ID, ORG);
  });

  it("returns 404 when the scholarship isn't in the org", async () => {
    getScholarshipByIdMock.mockResolvedValueOnce(undefined);
    const res = await scholarshipsRouter.request(`/scholarships/${SCHOLARSHIP_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
