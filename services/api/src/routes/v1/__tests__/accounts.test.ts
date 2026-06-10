import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so the apiKeyAuth middleware
// and the route handlers use our stubs instead of hitting the real DB.
const validateApiKeyMock = vi.fn();
const listAccountsMock = vi.fn();
const bulkInviteByEmailMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listAccounts: listAccountsMock,
    bulkInviteByEmail: bulkInviteByEmailMock,
  };
});

const { accountsRouter } = await import("../accounts");
const { errorHandler } = await import("../../../middleware/error-handler");

// Mirror app-level error handling so middleware-thrown errors (Forbidden,
// Unauthenticated) map to status codes instead of bubbling as 500.
accountsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const KEY_ID = "22222222-2222-4222-8222-222222222222";
const ACCOUNT_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };
const JSON_HEADER = { ...AUTH_HEADER, "Content-Type": "application/json" };

function accountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ACCOUNT_ID,
    email: "member@example.com",
    name: "Jane Doe",
    firstName: "Jane",
    lastName: "Doe",
    role: "member",
    adminRoles: [],
    isDeveloper: false,
    status: "active",
    invitedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  validateApiKeyMock.mockReset();
  listAccountsMock.mockReset();
  bulkInviteByEmailMock.mockReset();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: KEY_ID,
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("GET /accounts", () => {
  it("returns the org's accounts with role + admin fields", async () => {
    listAccountsMock.mockResolvedValue([accountRow()]);
    const res = await accountsRouter.request("/accounts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    // Defaults applied: limit 50, offset 0.
    expect(listAccountsMock).toHaveBeenCalledWith(ORG_ID, { limit: 50, offset: 0 });
    await expect(res.json()).resolves.toEqual([accountRow()]);
  });

  it("normalizes legacy adminRoles ['' ] sentinel to []", async () => {
    listAccountsMock.mockResolvedValue([accountRow({ adminRoles: [""] })]);
    const res = await accountsRouter.request("/accounts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual([accountRow({ adminRoles: [] })]);
  });

  it("drops unknown adminRoles entries while keeping known ones", async () => {
    listAccountsMock.mockResolvedValue([accountRow({ adminRoles: ["finance", "bogus", ""] })]);
    const res = await accountsRouter.request("/accounts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual([accountRow({ adminRoles: ["finance"] })]);
  });

  it("forwards limit/offset pagination params", async () => {
    listAccountsMock.mockResolvedValue([]);
    const res = await accountsRouter.request("/accounts?limit=10&offset=20", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listAccountsMock).toHaveBeenCalledWith(ORG_ID, { limit: 10, offset: 20 });
  });

  it("returns 400 when limit exceeds the max of 100", async () => {
    const res = await accountsRouter.request("/accounts?limit=101", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listAccountsMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["dues:read"], plan: "free" });
    const res = await accountsRouter.request("/accounts", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listAccountsMock).not.toHaveBeenCalled();
  });

  it("returns 401 with no Authorization header", async () => {
    const res = await accountsRouter.request("/accounts");
    expect(res.status).toBe(401);
  });

  it("scopes the query to the key's org", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: "99999999-9999-4999-8999-999999999999",
      keyId: KEY_ID,
      scopes: ["members:read"],
      plan: "free",
    });
    listAccountsMock.mockResolvedValue([]);
    const res = await accountsRouter.request("/accounts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listAccountsMock).toHaveBeenCalledWith("99999999-9999-4999-8999-999999999999", { limit: 50, offset: 0 });
  });
});

describe("POST /accounts/bulk-invite", () => {
  it("invites members and returns per-email results", async () => {
    bulkInviteByEmailMock.mockResolvedValue([
      { email: "new@example.com", status: "invited" },
      { email: "already@example.com", status: "already_member" },
      { email: "missing@example.com", status: "error", error: "No member found for this email in the camp" },
    ]);
    const res = await accountsRouter.request("/accounts/bulk-invite", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ emails: ["new@example.com", "already@example.com", "missing@example.com"] }),
    });
    expect(res.status).toBe(200);
    expect(bulkInviteByEmailMock).toHaveBeenCalledWith(ORG_ID, [
      "new@example.com",
      "already@example.com",
      "missing@example.com",
    ]);
    await expect(res.json()).resolves.toEqual([
      { email: "new@example.com", status: "invited" },
      { email: "already@example.com", status: "already_member" },
      { email: "missing@example.com", status: "error", error: "No member found for this email in the camp" },
    ]);
  });

  it("reports an already-invited email as already_member", async () => {
    bulkInviteByEmailMock.mockResolvedValue([{ email: "already@example.com", status: "already_member" }]);
    const res = await accountsRouter.request("/accounts/bulk-invite", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ emails: ["already@example.com"] }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual([{ email: "already@example.com", status: "already_member" }]);
  });

  it("returns 400 for an empty emails array", async () => {
    const res = await accountsRouter.request("/accounts/bulk-invite", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ emails: [] }),
    });
    expect(res.status).toBe(400);
    expect(bulkInviteByEmailMock).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed email", async () => {
    const res = await accountsRouter.request("/accounts/bulk-invite", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ emails: ["not-an-email"] }),
    });
    expect(res.status).toBe(400);
    expect(bulkInviteByEmailMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["members:read"], plan: "free" });
    const res = await accountsRouter.request("/accounts/bulk-invite", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ emails: ["new@example.com"] }),
    });
    expect(res.status).toBe(403);
    expect(bulkInviteByEmailMock).not.toHaveBeenCalled();
  });

  it("scopes the invite to the key's org", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: "99999999-9999-4999-8999-999999999999",
      keyId: KEY_ID,
      scopes: ["members:write"],
      plan: "free",
    });
    bulkInviteByEmailMock.mockResolvedValue([{ email: "new@example.com", status: "invited" }]);
    const res = await accountsRouter.request("/accounts/bulk-invite", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ emails: ["new@example.com"] }),
    });
    expect(res.status).toBe(200);
    expect(bulkInviteByEmailMock).toHaveBeenCalledWith("99999999-9999-4999-8999-999999999999", ["new@example.com"]);
  });
});
