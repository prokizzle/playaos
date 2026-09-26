import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listImportantDatesMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listImportantDates: listImportantDatesMock,
  };
});

const { importantDatesRouter } = await import("../important-dates");
const { errorHandler } = await import("../../../middleware/error-handler");

importantDatesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["org:read"],
    plan: "free",
  });
});

describe("GET /important-dates (PLA-1268)", () => {
  it("lists dates on org:read and passes the year filter", async () => {
    listImportantDatesMock.mockResolvedValueOnce([
      {
        id: "d1",
        title: "Build week",
        description: null,
        date: "2026-08-24",
        endDate: "2026-08-30",
        category: "event",
        year: 2026,
      },
    ]);

    const res = await importantDatesRouter.request("/important-dates?year=2026", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ title: string }>;
    expect(body).toHaveLength(1);
    expect(body[0].title).toBe("Build week");
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, 2026);
  });

  it("omits the year when not provided", async () => {
    listImportantDatesMock.mockResolvedValueOnce([]);
    await importantDatesRouter.request("/important-dates", { headers: AUTH_HEADER });
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, undefined);
  });

  it("returns 403 when the key lacks org:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await importantDatesRouter.request("/important-dates", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listImportantDatesMock).not.toHaveBeenCalled();
  });
});
