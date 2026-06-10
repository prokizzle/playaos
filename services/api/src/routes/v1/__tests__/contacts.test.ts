import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + listContacts before importing the router so the
// apiKeyAuth middleware and route handler use our stubs instead of the DB.
const validateApiKeyMock = vi.fn();
const listContactsMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listContacts: listContactsMock,
  };
});

const { contactsRouter } = await import("../contacts");
const { errorHandler } = await import("../../../middleware/error-handler");

contactsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

const CONTACT_ROW = {
  id: "33333333-3333-3333-3333-333333333333",
  name: "Dusty Rhodes",
  email: "dusty@example.com",
  phone: "+15555550123",
  role: "member",
  status: "registered",
};

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read"],
    plan: "free",
  });
  // Drizzle returns rows as a plain array.
  listContactsMock.mockResolvedValue([CONTACT_ROW]);
});

describe("GET /contacts", () => {
  it("returns the contact directory (happy path)", async () => {
    const res = await contactsRouter.request("/contacts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual([CONTACT_ROW]);
    expect(listContactsMock).toHaveBeenCalledWith(
      ORG_ID,
      { role: undefined, status: undefined, search: undefined, limit: 50, offset: 0 },
      "name",
    );
  });

  it("passes the role filter through", async () => {
    const res = await contactsRouter.request("/contacts?role=admin", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listContactsMock).toHaveBeenCalledWith(
      ORG_ID,
      { role: "admin", status: undefined, search: undefined, limit: 50, offset: 0 },
      "name",
    );
  });

  it("passes the status filter through", async () => {
    const res = await contactsRouter.request("/contacts?status=registered", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listContactsMock).toHaveBeenCalledWith(
      ORG_ID,
      { role: undefined, status: "registered", search: undefined, limit: 50, offset: 0 },
      "name",
    );
  });

  it("passes the search filter through", async () => {
    const res = await contactsRouter.request("/contacts?search=dusty", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listContactsMock).toHaveBeenCalledWith(
      ORG_ID,
      { role: undefined, status: undefined, search: "dusty", limit: 50, offset: 0 },
      "name",
    );
  });

  it("passes the sort param through", async () => {
    const res = await contactsRouter.request("/contacts?sort=email", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listContactsMock).toHaveBeenCalledWith(
      ORG_ID,
      { role: undefined, status: undefined, search: undefined, limit: 50, offset: 0 },
      "email",
    );
  });

  it("rejects an invalid role at the validation layer (400)", async () => {
    const res = await contactsRouter.request("/contacts?role=ghost", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listContactsMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks the members:read scope (admin-gate)", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: [],
      plan: "free",
    });
    const res = await contactsRouter.request("/contacts", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listContactsMock).not.toHaveBeenCalled();
  });

  it("scopes the query to the authenticated key's org", async () => {
    const otherOrg = "99999999-9999-9999-9999-999999999999";
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: otherOrg,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["members:read"],
      plan: "free",
    });
    const res = await contactsRouter.request("/contacts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listContactsMock).toHaveBeenCalledWith(otherOrg, expect.any(Object), "name");
  });
});
