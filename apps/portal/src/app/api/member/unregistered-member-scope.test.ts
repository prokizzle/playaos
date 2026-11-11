// @vitest-environment node
/**
 * playa-0i3qp.11.2.61: gates, dashboard and documents answer a member with no participation in the
 * configured year's event as the web member pages do, through the real `getMemberApiEventScope` →
 * `getRequestEventScope` → `resolveEventContextAccess` → `assertEventAccess` chain. Only the leaves
 * are mocked: the forwarded `?eventId=` header, the event and participation rows, the configured
 * camp year, the year's event resolution and each route's loaders.
 *
 * - Year path, no event open to the member: 200. Gates are NO_GATES (the web shell renders no gate);
 *   dashboard and documents carry `scopeNotice`, the web's "no event available to you".
 * - Explicit `?eventId=`: 404, as the web's notFound().
 * - A year with real candidates: 409 EVENT_REQUIRED, unchanged.
 * - documents/sign: unchanged, still refused.
 */
import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  eventIdHeader: null as string | null,
  getEventById: vi.fn(),
  participationRows: [] as { profileId: string; status: string }[],
  resolveEventScope: vi.fn(),
  getActiveYear: vi.fn(),
  getGateStatuses: vi.fn(),
  getMemberScopeDocuments: vi.fn(),
  findProfile: vi.fn(),
  signMemberDocument: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(m.eventIdHeader ? { "x-playaos-event-id": m.eventIdHeader } : {}),
}));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(async () => ({
    user: { id: "member-1", orgId: ORG_ID, email: "m@example.com", role: "member" },
    error: null,
  })),
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db", () => ({ getEventById: m.getEventById }));
// The participation lookup in resolveEventContextAccess: select → from → where → limit.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => m.participationRows }) }) }),
    query: { profiles: { findFirst: m.findProfile } },
  },
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveEventScope,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.getActiveYear }));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: async () => CAMP_YEAR,
}));
vi.mock("@playa-os/portal-data/gates/server", () => ({ getGateStatuses: m.getGateStatuses }));
vi.mock("@/app/member/documents/load-member-documents", () => ({
  getMemberScopeDocuments: m.getMemberScopeDocuments,
}));
vi.mock("@playa-os/portal-data/documents/member-signing", () => ({ signMemberDocument: m.signMemberDocument }));
// Vite resolves this subpath through portal-data's `./*/*` export to the `.tsx` target first.
vi.mock("@playa-os/portal-data/dates/important-dates-scope", () => ({ importantDatesScopeCondition: vi.fn() }));

const { GET: gatesGET } = await import("./gates/route");
const { GET: dashboardGET } = await import("./dashboard/route");
const { GET: documentsGET } = await import("./documents/route");
const { POST: signPOST } = await import("./documents/sign/route");

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const EVENT_A_ID = "00000000-0000-4000-8000-0000000000a1";
const EVENT_B_ID = "00000000-0000-4000-8000-0000000000b1";
const CAMP_YEAR = 2026;

function event(id: string, name: string) {
  return {
    id,
    orgId: ORG_ID,
    name,
    slug: name.toLowerCase().replace(" ", "-"),
    status: "published",
    startDate: `${CAMP_YEAR}-08-25`,
    endDate: `${CAMP_YEAR}-09-02`,
  };
}
const EVENT_A = event(EVENT_A_ID, "Burn A");
const EVENT_B = event(EVENT_B_ID, "Burn B");
const NOTICE = { code: "EVENT_REQUIRED", year: CAMP_YEAR, candidates: [] };
const NO_GATES_BODY = {
  active: { gate: "active", status: "unlocked", requirements: [] },
  shift: { gate: "shift", status: "unlocked", requirements: [] },
  shelter: { gate: "shelter", status: "unlocked", requirements: [] },
};

const get = (path: string) => new Request(`https://camp.playaos.app${path}`) as unknown as NextRequest;
const sign = () =>
  signPOST(
    new Request("https://camp.playaos.app/api/member/documents/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ documentId: "00000000-0000-4000-8000-0000000000d1" }),
    }) as unknown as NextRequest,
  );

/** The configured year resolves to one published event. */
const singleEventYear = () => m.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT_A });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
  m.eventIdHeader = null;
  m.participationRows = [];
  m.getEventById
    .mockReset()
    .mockImplementation(async (orgId: string, id: string) =>
      orgId === ORG_ID ? [EVENT_A, EVENT_B].find((e) => e.id === id) : undefined,
    );
  m.resolveEventScope.mockReset();
  m.getActiveYear.mockReset().mockResolvedValue({ year: CAMP_YEAR });
  m.getGateStatuses.mockReset();
  m.getMemberScopeDocuments.mockReset().mockResolvedValue([]);
  m.findProfile.mockReset().mockResolvedValue({ id: "member-1", name: "River Camper", referralCode: "RIVER" });
  m.signMemberDocument.mockReset();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member API, no event of the configured year open to the member (playa-0i3qp.11.2.61)", () => {
  it("gates: 200 with no gates and no notice, as the web member shell", async () => {
    singleEventYear();
    const res = await gatesGET(get("/api/member/gates"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject(NO_GATES_BODY);
    expect(body).not.toHaveProperty("scopeNotice");
    expect(m.getGateStatuses).not.toHaveBeenCalled();
  });

  it("dashboard: 200 with the profile, empty sections and the notice", async () => {
    singleEventYear();
    const res = await dashboardGET(get("/api/member/dashboard"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      profile: { id: "member-1", name: "River Camper" },
      payment: null,
      shelter: null,
      upcomingShifts: [],
      unsignedDocumentsCount: 0,
      importantDates: [],
      scopeNotice: NOTICE,
    });
    expect(m.getMemberScopeDocuments).not.toHaveBeenCalled();
  });

  it("documents: 200 with an empty list and the notice", async () => {
    singleEventYear();
    const res = await documentsGET(get("/api/member/documents"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ documents: [], unsignedCount: 0, scopeNotice: NOTICE });
    expect(m.getMemberScopeDocuments).not.toHaveBeenCalled();
  });

  it("documents/sign: still refused, with no signature attempted", async () => {
    singleEventYear();
    expect((await sign()).status).toBe(409);
    expect(m.signMemberDocument).not.toHaveBeenCalled();
  });
});

describe("member API scope refusals that stay (playa-0i3qp.11.2.61)", () => {
  const ROUTES = [
    ["gates", () => gatesGET(get(`/api/member/gates?eventId=${EVENT_A_ID}`))],
    ["dashboard", () => dashboardGET(get(`/api/member/dashboard?eventId=${EVENT_A_ID}`))],
    ["documents", () => documentsGET(get(`/api/member/documents?eventId=${EVENT_A_ID}`))],
  ] as const;

  it.each(ROUTES)("%s: 404 for an explicit ?eventId= the member is not registered for", async (_name, call) => {
    m.eventIdHeader = EVENT_A_ID;
    expect((await call()).status).toBe(404);
  });

  it.each(ROUTES)("%s: 409 with both candidates for a year the member can choose in", async (_name, call) => {
    m.participationRows = [{ profileId: "member-1", status: "confirmed" }];
    m.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: CAMP_YEAR,
      candidates: [EVENT_A, EVENT_B],
    });
    const res = await call();
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual([EVENT_A_ID, EVENT_B_ID]);
  });
});

describe("member API, registered member (playa-0i3qp.11.2.61)", () => {
  it("documents reads the year's event and sends no notice", async () => {
    m.participationRows = [{ profileId: "member-1", status: "confirmed" }];
    singleEventYear();
    const res = await documentsGET(get("/api/member/documents"));
    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty("scopeNotice");
    expect(JSON.stringify(m.getMemberScopeDocuments.mock.calls[0]?.at(-1))).toContain(EVENT_A_ID);
  });
});
