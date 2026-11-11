import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * playa-0i3qp.11.2.24: the member onboarding API routes resolve the request's event scope through the
 * real `getMemberApiEventScope` → `getRequestEventScope` chain (ADR-132), never the server clock.
 * Only the leaves are mocked: the forwarded `?eventId=` header, the event access check, the
 * configured camp year and the year's event resolution. Each route's own tests cover what it reads
 * for a given scope.
 */

const mocks = vi.hoisted(() => ({
  eventIdHeader: null as string | null,
  resolveEventContextSelection: vi.fn(),
  resolveEventScope: vi.fn(),
  getActiveYear: vi.fn(),
  getGateStatuses: vi.fn(),
  getMemberScopeDocuments: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(mocks.eventIdHeader ? { "x-playaos-event-id": mocks.eventIdHeader } : {}),
}));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (body: unknown, status = 200) => Response.json(body, { status }),
  getAuthenticatedUser: vi.fn(async () => ({
    user: { id: "member-1", orgId: "org-1", email: "m@example.com", role: "member" },
    error: null,
  })),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: mocks.resolveEventContextSelection,
  resolveEventContextAccess: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolveEventScope,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.getActiveYear }));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: async () => CAMP_YEAR,
}));
vi.mock("@playa-os/portal-data/gates/server", () => ({ getGateStatuses: mocks.getGateStatuses }));
vi.mock("@/app/member/documents/load-member-documents", () => ({
  getMemberScopeDocuments: mocks.getMemberScopeDocuments,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
// The dashboard's 409 returns before it reads dates. Vite resolves this subpath through
// portal-data's `./*/*` export to the `.tsx` target first, so it is mocked as dashboard/route.test.ts does.
vi.mock("@playa-os/portal-data/dates/important-dates-scope", () => ({ importantDatesScopeCondition: vi.fn() }));

import type { NextRequest } from "next/server";

import { GET as dashboardGET } from "./dashboard/route";
import { GET as documentsGET } from "./documents/route";
import { GET as gatesGET } from "./gates/route";

const CAMP_YEAR = 2026;
const CLOCK_YEAR = 2031;

function event(id: string, name: string) {
  return { id, name, slug: id, status: "published", startDate: `${CAMP_YEAR}-08-25`, endDate: `${CAMP_YEAR}-09-02` };
}
const EVENT_A = event("event-a", "Burn A");
const EVENT_B = event("event-b", "Burn B");

const gate = (name: string) => ({ gate: name, status: "unlocked", requirements: [], message: undefined });
const GATES = { active: gate("active"), shift: gate("shift"), shelter: gate("shelter"), overallReadiness: 100 };

function request(path: string): NextRequest {
  return new Request(`https://camp.playaos.app${path}`) as unknown as NextRequest;
}

const ROUTES = [
  { name: "gates", GET: gatesGET, path: "/api/member/gates", loader: mocks.getGateStatuses },
  { name: "documents", GET: documentsGET, path: "/api/member/documents", loader: mocks.getMemberScopeDocuments },
] as const;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(`${CLOCK_YEAR}-03-01T12:00:00Z`));
  mocks.eventIdHeader = null;
  mocks.resolveEventContextSelection
    .mockReset()
    .mockImplementation(async (_actor, { eventId }) =>
      [EVENT_A, EVENT_B].find((candidate) => candidate.id === eventId),
    );
  mocks.resolveEventScope.mockReset();
  mocks.getActiveYear.mockReset().mockResolvedValue({ year: CAMP_YEAR });
  mocks.getGateStatuses.mockReset().mockResolvedValue(GATES);
  mocks.getMemberScopeDocuments.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe.each(ROUTES)("GET /api/member/$name request scope (playa-0i3qp.11.2.24)", ({ GET, path, loader }) => {
  it("reads the ?eventId= event", async () => {
    mocks.eventIdHeader = EVENT_A.id;
    const res = await GET(request(`${path}?eventId=${EVENT_A.id}`));
    expect(res.status).toBe(200);
    const scope = loader.mock.calls[0]?.at(-1);
    expect(JSON.stringify(scope)).toContain(EVENT_A.id);
    expect(mocks.getActiveYear).not.toHaveBeenCalled();
  });

  it("answers a year-only call with two same-year events with 409 EVENT_REQUIRED and both candidates", async () => {
    mocks.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: CAMP_YEAR,
      candidates: [EVENT_A, EVENT_B],
    });
    const res = await GET(request(path));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({ code: "EVENT_REQUIRED", details: { year: CAMP_YEAR } });
    expect(body.details.candidates.map((candidate: { id: string }) => candidate.id)).toEqual([EVENT_A.id, EVENT_B.id]);
    expect(loader).not.toHaveBeenCalled();
  });

  it("reads the configured camp year on the annual path, not the clock year", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "annual", year: CAMP_YEAR });
    const res = await GET(request(path));
    expect(res.status).toBe(200);
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: CAMP_YEAR });
    const scope = JSON.stringify(loader.mock.calls[0]?.at(-1));
    expect(scope).toContain(`"year":${CAMP_YEAR}`);
    expect(scope).not.toContain(String(CLOCK_YEAR));
  });
});

describe("GET /api/member/dashboard request scope (playa-0i3qp.11.2.24)", () => {
  it("answers a year-only call with two same-year events with 409 EVENT_REQUIRED and both candidates", async () => {
    mocks.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: CAMP_YEAR,
      candidates: [EVENT_A, EVENT_B],
    });
    const res = await dashboardGET(request("/api/member/dashboard"));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.details.candidates.map((candidate: { id: string }) => candidate.id)).toEqual([EVENT_A.id, EVENT_B.id]);
    expect(mocks.getMemberScopeDocuments).not.toHaveBeenCalled();
  });
});
