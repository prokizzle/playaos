// @vitest-environment node
import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * GET /api/member/shelters on the member's resolved scope (playa-0i3qp.11.124, Copilot
 * r4558693728). After a year link opened the year's single event, the onboarding wizard's
 * shelter lookup sends no `eventId`; it used to read only the raw selection and answer 400.
 */

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockWhere: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.mockRequireOrgContext }));
vi.mock("@/lib/member-api-scope", () => ({ getMemberApiEventScope: h.mockGetScope }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: h.mockWhere }) }) },
}));

const { GET } = await import("./route");

const lookup = () => GET(new NextRequest("https://camp.playaos.app/api/member/shelters?ownerId=owner-1"));

beforeEach(() => {
  h.mockRequireOrgContext.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "profile-1", role: "member" });
  h.mockGetScope.mockReset();
  h.mockWhere.mockReset().mockResolvedValue([{ id: "s-1", name: "Dome", shelterType: "dome" }]);
});

describe("GET /api/member/shelters", () => {
  it("lists the owner's shelters for the event the scope resolved, with no eventId sent", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event", event: { id: "sole-event" }, year: 2026 });

    const res = await lookup();

    expect(res.status).toBe(200);
    expect(h.mockGetScope).toHaveBeenCalledWith({ id: "profile-1", orgId: "org-1", role: "member" });
    expect(h.mockWhere).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({ shelters: [{ id: "s-1", name: "Dome", shelterType: "dome" }] });
  });

  it("asks for an event on an annual year and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const res = await lookup();

    expect(res.status).toBe(400);
    expect(h.mockWhere).not.toHaveBeenCalled();
  });

  it.each([
    ["a year with several events", { kind: "event_required", year: 2026, candidates: [{ id: "a" }] }, 409],
    ["an event the member cannot use", { kind: "event_not_found" }, 404],
  ])("answers the scope error for %s", async (_label, scope, status) => {
    h.mockGetScope.mockResolvedValue(scope);

    const res = await lookup();

    expect(res.status).toBe(status);
    expect(h.mockWhere).not.toHaveBeenCalled();
  });
});
