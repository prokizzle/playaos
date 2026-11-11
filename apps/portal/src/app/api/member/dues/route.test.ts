import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
  getActiveYear: vi.fn(),
  resolveEventScope: vi.fn(),
  resolveEventContextSelection: vi.fn(),
  loadEventComparisonYear: vi.fn(),
  select: vi.fn(),
  auth: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: h.auth,
  apiError: (message: string, status: number) => Response.json({ error: message }, { status }),
  apiSuccess: <T>(data: T, status = 200) => Response.json(data, { status }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

// The real event-scope resolution (apps/portal/src/lib/request-event-scope.ts) runs over these:
// the header portal middleware forwards, the event lookup, and the configured-year rule.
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
vi.mock("@playa-os/portal-data/dues/select-member-tier", () => ({
  selectMemberDuesTier: (...args: unknown[]) => h.select(...args),
}));

import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";

// Compile the route during collection with hoisted mocks, outside the first request's test timeout.
import { POST } from "./route";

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
const SELECTED = { feeTierId: "tier-1", name: "base_dues", displayName: "Base", amount: 995 };

function setDefaultScope() {
  h.requestHeaders.clear();
  h.getActiveYear.mockResolvedValue({ year: ACTIVE_YEAR, orgId: "org-1", status: "active" });
  // A configured year with no event: the annual path.
  h.resolveEventScope.mockResolvedValue({ status: "annual", year: ACTIVE_YEAR });
  h.resolveEventContextSelection.mockResolvedValue(null);
  h.loadEventComparisonYear.mockResolvedValue(ACTIVE_YEAR);
}

/** Select `eventId` the way portal middleware does for `?eventId=`, Bearer requests included. */
function selectEvent(event: typeof EVENT | null, eventId = event?.id ?? "event-x") {
  h.requestHeaders.set("x-playaos-event-id", eventId);
  h.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
    event && selection.eventId === event.id ? event : null,
  );
}

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/member/dues", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  setDefaultScope();
  h.auth.mockResolvedValue({ user: { id: "user-1", role: "member", orgId: "org-1" }, error: null });
  h.select.mockResolvedValue(SELECTED);
});

describe("POST /api/member/dues", () => {
  it("returns 401 when not authenticated", async () => {
    h.auth.mockResolvedValue({ user: null, error: "Invalid or expired token" });
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(401);
    expect(h.select).not.toHaveBeenCalled();
  });

  it("returns 401 Unauthorized when user is null with no error message", async () => {
    h.auth.mockResolvedValue({ user: null, error: null });
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Unauthorized");
  });

  it("returns 400 when tier is missing from body", async () => {
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    expect(h.select).not.toHaveBeenCalled();
  });

  it("selects in the configured camp year on the annual path, not the server clock", async () => {
    vi.useFakeTimers({ now: new Date("2031-03-01T00:00:00Z"), shouldAdvanceTime: true });
    try {
      const res = await POST(makeRequest({ tier: "base" }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ selectedTier: "base", tierName: "Base", amount: 995 });
    } finally {
      vi.useRealTimers();
    }
    expect(h.select).toHaveBeenCalledWith("org-1", "user-1", { year: ACTIVE_YEAR }, "base");
  });

  it("selects for the requested event", async () => {
    selectEvent(EVENT);
    h.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(200);
    expect(h.select).toHaveBeenCalledWith("org-1", "user-1", { year: ACTIVE_YEAR, eventId: EVENT.id }, "base");
  });

  it("returns 404 for a foreign or unpublished event without selecting", async () => {
    selectEvent(null, "event-foreign");
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Event not found", code: "NOT_FOUND" });
    expect(h.select).not.toHaveBeenCalled();
  });

  it("returns 400 VALIDATION with no configured camp year", async () => {
    h.getActiveYear.mockResolvedValue(null);
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION", details: { reason: "no_active_year" } });
    expect(h.select).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED, with the scope candidates, when the year has several events", async () => {
    const candidates = [EVENT, { ...EVENT, id: "event-b", slug: "burn-b" }];
    h.resolveEventScope.mockResolvedValue({ status: "event_required", year: ACTIVE_YEAR, candidates });
    h.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
      candidates.find((candidate) => candidate.id === selection.eventId),
    );
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.year).toBe(ACTIVE_YEAR);
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual(["event-a", "event-b"]);
    expect(h.select).not.toHaveBeenCalled();
  });

  it("returns 400 Invalid tier from the writer", async () => {
    h.select.mockRejectedValue(new ValidationError("Invalid tier"));
    const res = await POST(makeRequest({ tier: "invalid_tier" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid tier");
  });

  it("returns 400 with the blocking rule when the member is not eligible", async () => {
    h.select.mockRejectedValue(new ValidationError("Requires the RV add-on"));
    const res = await POST(makeRequest({ tier: "supporter" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Requires the RV add-on");
  });

  it("returns 403 when the event is archived", async () => {
    selectEvent(EVENT);
    h.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
    h.select.mockRejectedValue(new EventReadOnlyError(EVENT.id));
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(EventReadOnlyError.MESSAGE);
  });

  it("returns 404 Profile not found when the member's profile is gone", async () => {
    h.select.mockRejectedValue(new NotFoundError("Profile", "user-1"));
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Profile not found");
  });

  it("returns 500 on unexpected error", async () => {
    h.select.mockRejectedValue(new Error("DB error"));
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Failed to select dues tier");
  });
});
