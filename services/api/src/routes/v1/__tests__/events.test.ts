import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listOrgEventsMock = vi.fn();

vi.mock("@playa-os/portal-data/org/events", () => ({
  EVENT_STATUSES: ["draft", "published", "archived"],
  listOrgEvents: (...args: unknown[]) => listOrgEventsMock(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  };
});

const { eventsRouter } = await import("../events");
const { errorHandler } = await import("../../../middleware/error-handler");

eventsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };
const EVENT = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Burning Man 2027",
  status: "published",
  startDate: "2027-08-29",
  endDate: "2027-09-06",
  timezone: "America/Los_Angeles",
};

function grant(scopes: string[]) {
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes,
    plan: "free",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  listOrgEventsMock.mockReset();
  listOrgEventsMock.mockResolvedValue([EVENT]);
  grant(["org:read"]);
});

describe("GET /events", () => {
  it("lists the key's camp's published events by default, without a member token", async () => {
    const res = await eventsRouter.request("/events", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([EVENT]);
    expect(listOrgEventsMock).toHaveBeenCalledWith(ORG, { status: "published" });
  });

  it("filters by status", async () => {
    const res = await eventsRouter.request("/events?status=draft", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    expect(listOrgEventsMock).toHaveBeenCalledWith(ORG, { status: "draft" });
  });

  it("rejects an unknown status", async () => {
    const res = await eventsRouter.request("/events?status=deleted", { headers: AUTH_HEADER });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: unknown; code: unknown; details?: { fields?: Record<string, string> } };
    expect(body).toMatchObject({ error: "Invalid request parameters", code: "VALIDATION" });
    expect(typeof body.details?.fields?.status).toBe("string");
    expect(listOrgEventsMock).not.toHaveBeenCalled();
  });

  it("requires org:read", async () => {
    grant(["members:read"]);

    const res = await eventsRouter.request("/events", { headers: AUTH_HEADER });

    expect(res.status).toBe(403);
    expect(listOrgEventsMock).not.toHaveBeenCalled();
  });
});
