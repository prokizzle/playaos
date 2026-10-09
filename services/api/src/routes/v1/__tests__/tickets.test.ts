import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const upsertMemberTicketFieldsMock = vi.fn();
const listTicketsMock = vi.fn();
const listAdminTicketRowsMock = vi.fn();
const getTicketByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    upsertMemberTicketFields: upsertMemberTicketFieldsMock,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listTickets: listTicketsMock,
    listAdminTicketRows: listAdminTicketRowsMock,
    getTicketById: getTicketByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const upsertCampYearMock = vi.fn();
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => upsertCampYearMock(...args),
}));

const { ticketsRouter } = await import("../tickets");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

ticketsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const TICKET_ID = "33333333-3333-4333-8333-333333333333";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function ticketRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TICKET_ID,
    orgId: ORG,
    userId: "44444444-4444-4444-8444-444444444444",
    year: 2026,
    ticketStatus: "need_ticket",
    ticketConfirmationNumber: null,
    ticketNotes: null,
    hasWillCallTicket: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  upsertMemberTicketFieldsMock.mockReset();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["tickets:read"],
    plan: "free",
  });
});

describe("GET /tickets", () => {
  it("lists ticket rows scoped to the key's org", async () => {
    listTicketsMock.mockResolvedValueOnce([ticketRow()]);
    const res = await ticketsRouter.request("/tickets?ticketStatus=need_ticket", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ ticketStatus: string }> };
    expect(body.data[0].ticketStatus).toBe("need_ticket");
    expect(listTicketsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ ticketStatus: "need_ticket", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks tickets:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await ticketsRouter.request("/tickets", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /tickets/admin", () => {
  it("returns the combined member, ticket, and vehicle-pass projection to admins", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG,
      keyId: "k",
      scopes: ["tickets:read", "vehicle-passes:read", "members:read"],
      plan: "free",
    });
    listAdminTicketRowsMock.mockResolvedValueOnce([
      {
        ...ticketRow(),
        vehiclePassStatus: "not_needed",
        vehiclePassConfirmation: "VP-123",
        profile: { name: "Ada Member", email: "ada@example.com" },
      },
    ]);

    const res = await ticketsRouter.request("/tickets/admin?year=2026", { headers: { ...ORG_KEY_ONLY, ...asAdmin() } });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      data: [
        {
          userId: "44444444-4444-4444-8444-444444444444",
          vehiclePassStatus: "not_needed",
          vehiclePassConfirmation: "VP-123",
          member: { id: "44444444-4444-4444-8444-444444444444", name: "Ada Member", email: "ada@example.com" },
        },
      ],
      nextCursor: null,
    });
    expect(listAdminTicketRowsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2026 }));
  });

  it("requires member, ticket, and vehicle-pass read scopes", async () => {
    const res = await ticketsRouter.request("/tickets/admin", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listAdminTicketRowsMock).not.toHaveBeenCalled();
  });

  it("rejects non-admin members even when API key has all read scopes", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG,
      keyId: "k",
      scopes: ["tickets:read", "vehicle-passes:read", "members:read"],
      plan: "free",
    });
    const res = await ticketsRouter.request("/tickets/admin", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(403);
    expect(listAdminTicketRowsMock).not.toHaveBeenCalled();
  });
});

describe("GET /tickets/:id", () => {
  it("returns a ticket row scoped to the key's org", async () => {
    getTicketByIdMock.mockResolvedValueOnce(ticketRow());
    const res = await ticketsRouter.request(`/tickets/${TICKET_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; orgId: string; ticketStatus: string };
    expect(body.id).toBe(TICKET_ID);
    expect(body.orgId).toBe(ORG);
    expect(body.ticketStatus).toBe("need_ticket");
    expect(getTicketByIdMock).toHaveBeenCalledWith(TICKET_ID, ORG);
  });

  it("returns 404 when the ticket row isn't in the org", async () => {
    getTicketByIdMock.mockResolvedValueOnce(undefined);
    const res = await ticketsRouter.request(`/tickets/${TICKET_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("member scoping (PLA-1195)", () => {
  it.each(["/tickets", `/tickets/${TICKET_ID}`])(
    "GET %s returns 401 with an org key but no member token",
    async (path) => {
      const res = await ticketsRouter.request(path, { headers: ORG_KEY_ONLY });
      expect(res.status).toBe(401);
      expect(listTicketsMock).not.toHaveBeenCalled();
      expect(getTicketByIdMock).not.toHaveBeenCalled();
    },
  );

  it("pins a non-admin member's list to their own rows", async () => {
    listTicketsMock.mockResolvedValue([]);
    await ticketsRouter.request("/tickets", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listTicketsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member filters by someone else", async () => {
    const res = await ticketsRouter.request(`/tickets?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listTicketsMock).not.toHaveBeenCalled();
  });

  it("returns 404 when a non-admin member fetches someone else's row, 200 for their own", async () => {
    getTicketByIdMock.mockResolvedValueOnce(ticketRow({ userId: OTHER_PROFILE_ID }));
    const foreign = await ticketsRouter.request(`/tickets/${TICKET_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(foreign.status).toBe(404);

    getTicketByIdMock.mockResolvedValueOnce(ticketRow({ userId: SELF_PROFILE_ID }));
    const own = await ticketsRouter.request(`/tickets/${TICKET_ID}`, { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(own.status).toBe(200);
  });

  it("lets an admin list the whole camp (no userId filter)", async () => {
    listTicketsMock.mockResolvedValue([]);
    await ticketsRouter.request("/tickets", { headers: AUTH_HEADER });
    expect(listTicketsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: undefined }));
  });
});

describe("PATCH /tickets/{id} (PLA-1266)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "k",
      scopes: ["tickets:read", "tickets:write"],
      plan: "free",
    });
    upsertCampYearMock.mockResolvedValue(undefined);
  });

  it("updates the ticket status", async () => {
    getTicketByIdMock.mockResolvedValue(ticketRow());
    const res = await ticketsRouter.request(`/tickets/${TICKET_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ ticketStatus: "have_ticket" }),
    });
    expect(res.status).toBe(200);
    expect(upsertCampYearMock).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444", 2026, ORG, {
      ticketStatus: "have_ticket",
    });
  });

  it("returns 404 when the row is missing", async () => {
    getTicketByIdMock.mockResolvedValue(undefined);
    const res = await ticketsRouter.request(`/tickets/${TICKET_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ ticketStatus: "have_ticket" }),
    });
    expect(res.status).toBe(404);
    expect(upsertCampYearMock).not.toHaveBeenCalled();
  });

  it("returns 400 when no fields are provided", async () => {
    const res = await ticketsRouter.request(`/tickets/${TICKET_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await ticketsRouter.request(`/tickets/${TICKET_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ ticketStatus: "have_ticket" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("PUT member/year tickets", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["tickets:write"], plan: "free" });
  });
  it("upserts by member and year, preserving omitted fields and accepting null", async () => {
    upsertMemberTicketFieldsMock.mockResolvedValue(ticketRow());
    const res = await ticketsRouter.request(`/members/${SELF_PROFILE_ID}/tickets/2027`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ ticketConfirmationNumber: null }),
    });
    expect(res.status).toBe(200);
    expect(upsertMemberTicketFieldsMock).toHaveBeenCalledWith(SELF_PROFILE_ID, 2027, ORG, {
      ticketConfirmationNumber: null,
    });
  });
  it("rejects member callers before writing", async () => {
    const res = await ticketsRouter.request(`/members/${SELF_PROFILE_ID}/tickets/2027`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ ticketConfirmationNumber: null }),
    });
    expect(res.status).toBe(403);
    expect(upsertMemberTicketFieldsMock).not.toHaveBeenCalled();
  });
  it("rejects org-key-only callers", async () => {
    const res = await ticketsRouter.request(`/members/${SELF_PROFILE_ID}/tickets/2027`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ ticketConfirmationNumber: null }),
    });
    expect(res.status).toBe(401);
    expect(upsertMemberTicketFieldsMock).not.toHaveBeenCalled();
  });
  it("returns 404 for a member from another camp", async () => {
    const { InvalidMemberError } = await import("@playa-os/db");
    upsertMemberTicketFieldsMock.mockRejectedValue(new InvalidMemberError());
    const res = await ticketsRouter.request(`/members/${OTHER_PROFILE_ID}/tickets/2027`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ ticketConfirmationNumber: null }),
    });
    expect(res.status).toBe(404);
  });
});
