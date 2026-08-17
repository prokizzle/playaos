import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listChecklistItemsMock = vi.fn();
const listOnboardingProgressMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listChecklistItems: listChecklistItemsMock,
    listOnboardingProgress: listOnboardingProgressMock,
  };
});

const { onboardingRouter } = await import("../onboarding");
const { errorHandler } = await import("../../../middleware/error-handler");

onboardingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["onboarding:read"],
    plan: "free",
  });
});

describe("GET /onboarding/checklist", () => {
  it("lists checklist items scoped to the key's org", async () => {
    listChecklistItemsMock.mockResolvedValueOnce([
      {
        id: "item-1",
        orgId: ORG,
        name: "Sign waiver",
        notes: null,
        firstTimerOnly: false,
        sortOrder: 0,
        checklistCategory: { id: "cat-1", name: "Paperwork", sortOrder: 0 },
      },
    ]);
    const res = await onboardingRouter.request("/onboarding/checklist", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ name: string }> };
    expect(body.data[0].name).toBe("Sign waiver");
    expect(listChecklistItemsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ limit: 51, offset: 0 }));
  });

  it("returns 403 when the key lacks onboarding:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await onboardingRouter.request("/onboarding/checklist", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /onboarding/progress", () => {
  it("lists progress filtered by user and year", async () => {
    const userId = "44444444-4444-4444-8444-444444444444";
    listOnboardingProgressMock.mockResolvedValueOnce([
      { id: "p1", orgId: ORG, userId, itemId: "item-1", year: 2026, completed: true },
    ]);
    const res = await onboardingRouter.request(`/onboarding/progress?userId=${userId}&year=2026`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(listOnboardingProgressMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ userId, year: 2026, limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks onboarding:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await onboardingRouter.request("/onboarding/progress", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});
