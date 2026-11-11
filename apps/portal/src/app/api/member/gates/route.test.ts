import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  apiError: vi.fn(
    (msg: string, status: number) =>
      new Response(JSON.stringify({ error: msg }), { status, headers: { "content-type": "application/json" } }),
  ),
  apiSuccess: vi.fn(
    (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  ),
  getAuthenticatedUser: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  getMemberApiEventScope: vi.fn(),
  getGateStatuses: vi.fn(),
}));

vi.mock("@/lib/member-api-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/member-api-scope")>()),
  getMemberApiEventScope: (...a: unknown[]) => mocks.getMemberApiEventScope(...a),
}));
vi.mock("@playa-os/portal-data/gates/server", () => ({
  getGateStatuses: (...a: unknown[]) => mocks.getGateStatuses(...a),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import type { NextRequest } from "next/server";

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";

import { GET } from "./route";

const gate = (name: string) => ({ gate: name, status: "complete", requirements: [], message: "" });
const STATUSES = { active: gate("active"), shift: gate("shift"), shelter: gate("shelter"), overallReadiness: 100 };
const request = new Request("https://test.playaos.app/api/member/gates") as unknown as NextRequest;

/**
 * playa-0i3qp.11.66: the gates route reads the request's event scope (ADR-132), never the server
 * clock, and returns 409 EVENT_REQUIRED when the year is ambiguous.
 */
describe("GET /api/member/gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1", orgId: "org-1", email: "m@example.com", role: "member" },
      error: null,
    } as never);
    mocks.getMemberApiEventScope.mockReset();
    mocks.getGateStatuses.mockReset().mockResolvedValue(STATUSES);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized", status: 401 } as never);
    expect((await GET(request)).status).toBe(401);
    expect(mocks.getGateStatuses).not.toHaveBeenCalled();
  });

  it("checks the gates of the request's event", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "event", event: { id: "evt-a" }, year: 2026 });

    const res = await GET(request);

    expect(res.status).toBe(200);
    expect(mocks.getGateStatuses).toHaveBeenCalledWith("user-1", "org-1", {
      kind: "event",
      eventId: "evt-a",
      year: 2026,
    });
    expect(await res.json()).toMatchObject({ active: { gate: "active" }, overallReadiness: 100 });
  });

  it("checks the configured camp year's gates on the annual path", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "annual", year: 2025 });

    await GET(request);

    expect(mocks.getGateStatuses).toHaveBeenCalledWith("user-1", "org-1", { kind: "annual", year: 2025 });
  });

  it("returns every gate unlocked with no requirements when the camp has no active year yet", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const res = await GET(request);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      active: { gate: "active", status: "unlocked", requirements: [] },
      shift: { gate: "shift", status: "unlocked", requirements: [] },
      shelter: { gate: "shelter", status: "unlocked", requirements: [] },
      overallReadiness: 100,
    });
    expect(mocks.getGateStatuses).not.toHaveBeenCalled();
  });

  it("shapes the no-year gates exactly like open gates read for an event", async () => {
    // checkAllGates reports an unlocked gate with no requirements and `message: undefined`.
    const open = (name: string) => ({ gate: name, status: "unlocked", requirements: [], message: undefined });
    mocks.getGateStatuses.mockResolvedValue({
      active: open("active"),
      shift: open("shift"),
      shelter: open("shelter"),
      overallReadiness: 100,
    });
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "event", event: { id: "evt-a" }, year: 2026 });
    const forEvent = await (await GET(request)).json();

    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    const noYear = await (await GET(request)).json();

    expect(noYear).toEqual(forEvent);
  });

  it("carries each gate's message on the event path", async () => {
    mocks.getGateStatuses.mockResolvedValue({
      ...STATUSES,
      shift: { gate: "shift", status: "locked", requirements: [], message: "Set your dates to sign up for shifts" },
    });
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "event", event: { id: "evt-a" }, year: 2026 });

    expect(await (await GET(request)).json()).toMatchObject({
      shift: { status: "locked", message: "Set your dates to sign up for shifts" },
    });
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year without reading gates", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: "event-a", name: "Burn A", slug: "burn-a", startDate: null, endDate: null }],
    });

    const res = await GET(request);

    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("EVENT_REQUIRED");
    expect(mocks.getGateStatuses).not.toHaveBeenCalled();
  });
});
