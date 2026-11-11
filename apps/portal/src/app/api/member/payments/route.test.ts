import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
  getActiveYear: vi.fn(),
  resolveEventScope: vi.fn(),
  resolveEventContextSelection: vi.fn(),
  loadEventComparisonYear: vi.fn(),
  balance: vi.fn(),
  history: vi.fn(),
  auth: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: h.auth,
  apiError: (message: string, status: number) => Response.json({ error: message }, { status }),
  apiSuccess: <T>(data: T, status = 200) => Response.json(data, { status }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

// The real event-scope resolution (apps/portal/src/lib/request-event-scope.ts) runs over these.
vi.mock("next/headers", () => ({ headers: async () => new Headers([...h.requestHeaders]) }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: (...args: unknown[]) => h.resolveEventContextSelection(...args),
  resolveEventContextAccess: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => h.resolveEventScope(...args),
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: (...args: unknown[]) => h.loadEventComparisonYear(...args),
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => h.getActiveYear(...args),
}));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  getMemberDuesBalance: (...args: unknown[]) => h.balance(...args),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: () => ({ orderBy: h.history }) }) }) },
}));

// Compile the route during collection with hoisted mocks, outside the first request's test timeout.
import { GET } from "./route";

const ACTIVE_YEAR = 2026;
const EVENT = {
  id: "event-a",
  name: "Burn A",
  slug: "burn-a",
  startDate: "2026-08-24",
  endDate: "2026-09-01",
  status: "published",
  timezone: "America/Los_Angeles",
};
const HISTORY_ROW = {
  id: "pay-1",
  amount: "100",
  paymentMethod: "givebutter",
  paymentStatus: "succeeded",
  givebutterTransactionId: "gb-1",
  paymentDate: "2026-02-01",
  createdAt: "2026-02-01T00:00:00Z",
};

function selectEvent(event: typeof EVENT | null, eventId = event?.id ?? "event-x") {
  h.requestHeaders.set("x-playaos-event-id", eventId);
  h.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
    event && selection.eventId === event.id ? event : null,
  );
}

const request = () =>
  new NextRequest("http://localhost/api/member/payments", { headers: { authorization: "Bearer test-token" } });

beforeEach(() => {
  vi.resetAllMocks();
  h.requestHeaders.clear();
  h.getActiveYear.mockResolvedValue({ year: ACTIVE_YEAR, orgId: "org-1", status: "active" });
  h.resolveEventScope.mockResolvedValue({ status: "annual", year: ACTIVE_YEAR });
  h.resolveEventContextSelection.mockResolvedValue(null);
  h.loadEventComparisonYear.mockResolvedValue(ACTIVE_YEAR);
  h.auth.mockResolvedValue({ user: { id: "user-1", role: "member", orgId: "org-1" }, error: null });
  h.history.mockResolvedValue([HISTORY_ROW]);
  h.balance.mockResolvedValue({ paymentStatus: "partial", amountOwed: "300", amountPaid: "100" });
});

describe("GET /api/member/payments", () => {
  it("reads the configured camp year's annual balance, not the server clock", async () => {
    vi.useFakeTimers({ now: new Date("2031-03-01T00:00:00Z"), shouldAdvanceTime: true });
    let res: Response;
    try {
      res = await GET(request());
    } finally {
      vi.useRealTimers();
    }
    expect(res.status).toBe(200);
    expect(h.balance).toHaveBeenCalledWith("org-1", "user-1", { year: ACTIVE_YEAR });
    const body = await res.json();
    expect(body.status).toEqual({ paymentStatus: "partial", amountOwed: "300", amountPaid: "100", remaining: 200 });
    expect(body.history).toHaveLength(1);
  });

  it("reads the requested event's balance", async () => {
    selectEvent(EVENT);
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(h.balance).toHaveBeenCalledWith("org-1", "user-1", { year: ACTIVE_YEAR, eventId: EVENT.id });
  });

  it("reads the single event that owns the configured year", async () => {
    h.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
    h.resolveEventContextSelection.mockResolvedValue(EVENT);
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(h.balance).toHaveBeenCalledWith("org-1", "user-1", { year: ACTIVE_YEAR, eventId: EVENT.id });
  });

  it("returns a null status and still the history with no configured camp year", async () => {
    h.getActiveYear.mockResolvedValue(null);
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(h.balance).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.status).toBeNull();
    expect(body.history.map((p: { id: string }) => p.id)).toEqual(["pay-1"]);
  });

  it("returns a null status when the member has no balance in the scope", async () => {
    h.balance.mockResolvedValue(undefined);
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBeNull();
  });

  it("returns 404 for a foreign or unpublished event", async () => {
    selectEvent(null, "event-foreign");
    const res = await GET(request());
    expect(res.status).toBe(404);
    expect(h.balance).not.toHaveBeenCalled();
  });

  it("keeps the /api/v1/dues 409 EVENT_REQUIRED shape when the year has several events", async () => {
    const candidates = [EVENT, { ...EVENT, id: "event-b", slug: "burn-b" }];
    h.resolveEventScope.mockResolvedValue({ status: "event_required", year: ACTIVE_YEAR, candidates });
    h.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
      candidates.find((candidate) => candidate.id === selection.eventId),
    );
    const res = await GET(request());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "2026 has more than one event. Choose the event to read or record dues for.",
      code: "EVENT_REQUIRED",
      details: { year: ACTIVE_YEAR, candidateEventIds: ["event-a", "event-b"] },
    });
    expect(h.balance).not.toHaveBeenCalled();
  });

  it("returns 401 when not authenticated", async () => {
    h.auth.mockResolvedValue({ user: null, error: "Invalid or expired token" });
    const res = await GET(request());
    expect(res.status).toBe(401);
  });
});
