// @vitest-environment node
/**
 * /api/member/profile for a member not registered for the scope's published event (#2441 review),
 * through the real `getMemberApiEventScope` → `getRequestEventScope` → `resolveEventContextAccess`
 * → `assertEventAccess` chain. Only the leaves are mocked: the forwarded `?eventId=` header, the
 * event and participation rows, the configured camp year, the year's event resolution, the readers
 * and the shared writer. A mocked successful scope is how the `read_member_event` / `mutate_own`
 * refusals got past route.test.ts.
 */
import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  eventIdHeader: null as string | null,
  getEventById: vi.fn(),
  participationRows: [] as { profileId: string; status: string }[],
  readerRows: new Map<unknown, unknown[]>(),
  actualReadEvent: undefined as undefined | ((...args: unknown[]) => Promise<unknown>),
  resolveEventScope: vi.fn(),
  getActiveYear: vi.fn(),
  readEvent: vi.fn(),
  readYear: vi.fn(),
  findProfile: vi.fn(),
  writeOwnProfileForScope: vi.fn(),
  update: vi.fn(),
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
  apiSuccess: (data: unknown) => Response.json({ data }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db", () => ({ getEventById: m.getEventById }));
// The participation lookup in resolveEventContextAccess: select → from → where → limit.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => m.participationRows }) }) }),
    // The real event reader's transaction: each select resolves to the rows queued for its table.
    transaction: (fn: (tx: unknown) => unknown) =>
      fn({
        select: () => ({
          from: (table: unknown) => ({ where: () => ({ limit: async () => m.readerRows.get(table) ?? [] }) }),
        }),
      }),
    update: m.update,
    query: { profiles: { findFirst: m.findProfile } },
  },
}));
vi.mock("@playa-os/db/queries", () => ({
  adminTeamScopeOf: (s: { kind: string; event?: { id: string }; year?: number }) =>
    s.kind === "event" ? { kind: "event", eventId: s.event?.id } : { kind: "annual", year: s.year },
  formatAdminTeamLabel: () => null,
  getAdminTeamNamesByProfile: async () => new Map(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveEventScope,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.getActiveYear }));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: async () => CAMP_YEAR,
}));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({ getYearsAttended: async () => [] }));
// The event reader runs for real (its queries hit the transaction fake above); calls are recorded.
vi.mock("@playa-os/portal-data/participation/member-profile-read", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/participation/member-profile-read")>();
  m.actualReadEvent = actual.readMemberEventParticipationFields as (...args: unknown[]) => Promise<unknown>;
  return { ...actual, readMemberEventParticipationFields: m.readEvent, readMemberYearParticipationFields: m.readYear };
});
vi.mock("@/lib/write-own-profile", () => ({ writeOwnProfileForScope: m.writeOwnProfileForScope }));

const { ValidationError } = await import("@playa-os/portal-infra/errors");
const { eventParticipations } = await import("@playa-os/db/schema");
const { GET, PATCH } = await import("./route");

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const EVENT_ID = "00000000-0000-4000-8000-0000000000a1";
const CAMP_YEAR = 2026;
const NOT_REGISTERED = "You aren't registered for this event";
const EVENT = {
  id: EVENT_ID,
  orgId: ORG_ID,
  name: "Burn A",
  slug: "burn-a",
  status: "published",
  startDate: `${CAMP_YEAR}-08-25`,
  endDate: `${CAMP_YEAR}-09-02`,
};

function request(method: "GET" | "PATCH", body?: unknown): NextRequest {
  return new Request("https://camp.playaos.app/api/member/profile", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as unknown as NextRequest;
}

const SCOPES = [
  [
    "an explicit ?eventId=",
    () => {
      m.eventIdHeader = EVENT_ID;
    },
  ],
  [
    "the configured year's single published event",
    () => {
      m.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
    },
  ],
] as const;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
  m.eventIdHeader = null;
  m.participationRows = [];
  m.getEventById
    .mockReset()
    .mockImplementation(async (orgId: string, id: string) => (orgId === ORG_ID && id === EVENT_ID ? EVENT : undefined));
  m.resolveEventScope.mockReset();
  m.getActiveYear.mockReset().mockResolvedValue({ year: CAMP_YEAR });
  m.readerRows.clear();
  m.readEvent.mockReset().mockImplementation((...args: unknown[]) => m.actualReadEvent?.(...args) ?? null);
  m.readYear.mockReset().mockResolvedValue(null);
  m.findProfile.mockReset().mockResolvedValue({ id: "member-1", name: "River Camper" });
  m.writeOwnProfileForScope.mockReset().mockRejectedValue(new ValidationError(NOT_REGISTERED));
  m.update.mockReset();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe.each(SCOPES)("/api/member/profile, unregistered member, %s", (_label, selectScope) => {
  it("GET returns the profile with isAttendingThisYear false, not 404 or 409", async () => {
    selectScope();
    const res = await GET(request("GET"));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({ id: "member-1", isAttendingThisYear: false, arrivalDate: null });
    expect(m.readEvent).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: "member-1", eventId: EVENT_ID }, CAMP_YEAR, {
      memberVisibleOnly: true,
    });
  });

  it("PATCH reaches the shared writer, which answers the documented 400", async () => {
    selectScope();
    const res = await PATCH(request("PATCH", { phone: "555-0101", arrivalDate: "2026-08-24" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: NOT_REGISTERED });
    expect(m.writeOwnProfileForScope).toHaveBeenCalledWith(
      { orgId: ORG_ID, profileId: "member-1" },
      expect.objectContaining({ kind: "event", event: expect.objectContaining({ id: EVENT_ID }) }),
      { phone: "555-0101" },
      { arrivalDate: "2026-08-24" },
    );
    expect(m.update).not.toHaveBeenCalled();
  });
});

describe.each(["declined", "cancelled"])("/api/member/profile, %s participation (#2441 review)", (status) => {
  it("GET reports no attendance and no retained participation values", async () => {
    // The scope check sees no member-visible row (its SQL filters by status); the reader finds the
    // retained one and must treat it as absent, as the writer does.
    m.eventIdHeader = EVENT_ID;
    m.readerRows.set(eventParticipations, [
      {
        id: "part-1",
        status,
        attendanceResponse: "attending",
        arrivalDate: "2026-08-24",
        departureDate: "2026-09-02",
        fieldsUpdatedAt: "2026-06-01T00:00:00Z",
      },
    ]);
    const res = await GET(request("GET"));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({ isAttendingThisYear: false, arrivalDate: null, departureDate: null });
  });
});

describe("/api/member/profile scope refusals that stay", () => {
  it("answers 404 for a draft ?eventId= even under read_description", async () => {
    m.eventIdHeader = EVENT_ID;
    m.getEventById.mockResolvedValue({ ...EVENT, status: "draft" });
    expect((await GET(request("GET"))).status).toBe(404);
    expect((await PATCH(request("PATCH", { phone: "555-0101" }))).status).toBe(404);
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
  });
});
