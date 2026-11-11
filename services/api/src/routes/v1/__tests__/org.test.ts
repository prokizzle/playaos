import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const getOrgConfigMock = vi.fn();
const getActiveYearMock = vi.fn();
const listEventsMock = vi.fn();

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => getActiveYearMock(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    getOrgConfig: getOrgConfigMock,
    listEvents: listEventsMock,
  };
});

const { orgRouter } = await import("../org");
const { errorHandler } = await import("../../../middleware/error-handler");

orgRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  getActiveYearMock.mockResolvedValue({ year: 2027 });
  listEventsMock.mockResolvedValue([]);
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["org:read"],
    plan: "free",
  });
});

describe("GET /org (PLA-1109 settings confirm)", () => {
  it("returns camp settings and features on org:read — no extra settings route", async () => {
    getOrgConfigMock.mockResolvedValueOnce({
      id: ORG,
      name: "Camp Example",
      slug: "example",
      preset: "burning-man",
      customDomain: null,
      settings: { timezone: "America/Los_Angeles" },
      features: { packing: true },
      plan: "pro",
      logoUrl: null,
      tagline: "Canonical tagline",
      description: "Canonical description",
    });
    const res = await orgRouter.request("/org", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      settings: { timezone: string };
      features: { packing: boolean };
      activeCampYear: number;
      configuredActiveCampYear: number | null;
    };
    expect(body).toMatchObject({ tagline: "Canonical tagline", description: "Canonical description" });
    expect(body.settings.timezone).toBe("America/Los_Angeles");
    expect(body.features.packing).toBe(true);
    expect(body.activeCampYear).toBe(2027);
    expect(body.configuredActiveCampYear).toBe(2027);
    expect(getActiveYearMock).toHaveBeenCalledTimes(1);
    expect(getActiveYearMock).toHaveBeenCalledWith(ORG);
    expect(getOrgConfigMock).toHaveBeenCalledWith(ORG);
  });

  it("reports no configured active camp year while preserving the legacy calendar fallback", async () => {
    getOrgConfigMock.mockResolvedValueOnce({
      id: ORG,
      name: "Camp Example",
      slug: "example",
      preset: null,
      customDomain: null,
      settings: null,
      features: null,
      plan: "free",
      logoUrl: null,
    });
    getActiveYearMock.mockResolvedValueOnce(null);
    const res = await orgRouter.request("/org", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      activeCampYear: new Date().getFullYear(),
      configuredActiveCampYear: null,
    });
    expect(getActiveYearMock).toHaveBeenCalledExactlyOnceWith(ORG);
  });

  it("preserves explicit branding clears instead of falling back to old settings", async () => {
    getOrgConfigMock.mockResolvedValueOnce({
      id: ORG,
      name: "Camp",
      slug: "camp",
      preset: null,
      customDomain: null,
      settings: { tagline: "Old tagline", description: "Old description" },
      features: null,
      plan: "free",
      logoUrl: null,
      tagline: null,
      description: null,
    });
    const res = await orgRouter.request("/org", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ tagline: null, description: null });
  });

  it("returns 403 when the key lacks org:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await orgRouter.request("/org", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getOrgConfigMock).not.toHaveBeenCalled();
  });

  it("lists the org's events with only contract fields (ADR-132)", async () => {
    getOrgConfigMock.mockResolvedValueOnce({
      id: ORG,
      name: "Camp Example",
      slug: "example",
      preset: null,
      customDomain: null,
      settings: null,
      features: null,
      plan: null,
      logoUrl: null,
    });
    const regional = {
      id: "33333333-3333-4333-8333-333333333333",
      orgId: ORG,
      name: "Regional",
      slug: "regional",
      status: "draft",
      startDate: "2027-05-01",
      endDate: "2027-05-03",
      capacity: 40,
      featureOverrides: {},
    };
    const main = {
      ...regional,
      id: "44444444-4444-4444-8444-444444444444",
      name: "Main",
      slug: "main",
      status: "published",
    };
    listEventsMock.mockResolvedValueOnce([regional, main]);

    const res = await orgRouter.request("/org", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: unknown[] };
    expect(body.events).toEqual([
      {
        id: regional.id,
        name: "Regional",
        slug: "regional",
        status: "draft",
        startDate: "2027-05-01",
        endDate: "2027-05-03",
      },
      { id: main.id, name: "Main", slug: "main", status: "published", startDate: "2027-05-01", endDate: "2027-05-03" },
    ]);
    expect(listEventsMock).toHaveBeenCalledWith(ORG);
  });
});
