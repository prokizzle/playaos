import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listTicketsMock = vi.fn();
const getTicketByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listTickets: listTicketsMock,
    getTicketById: getTicketByIdMock,
  };
});

const { ticketsRouter } = await import("../tickets");
const { errorHandler } = await import("../../../middleware/error-handler");

ticketsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const TICKET_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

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
