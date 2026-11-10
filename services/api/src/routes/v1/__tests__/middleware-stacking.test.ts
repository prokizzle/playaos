/**
 * PLA-1207: v1 sub-routers mount at "/" with `.use("*", ...withApiKey*)`, so
 * Hono runs every preceding router's middleware for every request. Without
 * idempotent guards, validateApiKey + checkRateLimit would run ~N times for a
 * late-mounted route (N = mount index). This test pins the count at 1 for both
 * the first-mounted (accounts) and last-mounted (members) routers.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const checkRateLimitMock = vi.fn();
const listAccountsMock = vi.fn();
const listProfilesMock = vi.fn();
const countProfilesMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: checkRateLimitMock,
    listAccounts: listAccountsMock,
    listProfiles: listProfilesMock,
    countProfiles: countProfilesMock,
  };
});

// The list route resolves the org's active camp year before returning; stub it so
// the middleware-count assertions don't depend on a database.
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: vi.fn().mockResolvedValue(2026),
  getActiveYear: vi.fn().mockResolvedValue({ year: 2026 }),
}));

const { v1Router } = await import("../index");
const { errorHandler } = await import("../../../middleware/error-handler");

v1Router.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read"],
    plan: "free",
  });
  checkRateLimitMock.mockResolvedValue({ allowed: true, count: 1, limit: 100, remaining: 99, retryAfter: null });
  listAccountsMock.mockResolvedValue([]);
  listProfilesMock.mockResolvedValue([]);
  countProfilesMock.mockResolvedValue(0);
});

describe("v1Router middleware stacking (PLA-1207)", () => {
  it("runs validateApiKey and checkRateLimit once for the first-mounted router", async () => {
    const res = await v1Router.request("/accounts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(validateApiKeyMock).toHaveBeenCalledTimes(1);
    expect(checkRateLimitMock).toHaveBeenCalledTimes(1);
  });

  it("runs validateApiKey and checkRateLimit once for the last-mounted router", async () => {
    const res = await v1Router.request("/members", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(validateApiKeyMock).toHaveBeenCalledTimes(1);
    expect(checkRateLimitMock).toHaveBeenCalledTimes(1);
  });

  it("fails the suite if either count rises above 1 (stacking regression)", async () => {
    await v1Router.request("/members", { headers: AUTH_HEADER });
    expect(validateApiKeyMock.mock.calls.length).toBeLessThanOrEqual(1);
    expect(checkRateLimitMock.mock.calls.length).toBeLessThanOrEqual(1);
  });
});
