// @vitest-environment node
/**
 * /api/member/profile reads and writes the request's event scope (playa-0i3qp.11.2.24, ADR-132),
 * never the clock year, and refuses non-canonical dates before any write.
 */
import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getMemberApiEventScope: vi.fn(),
  isRefusedForArchivedEvent: vi.fn(),
  writeOwnProfileForScope: vi.fn(),
  readEvent: vi.fn(),
  readYear: vi.fn(),
  findProfile: vi.fn(),
  teams: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: m.getAuthenticatedUser,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json({ data }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { update: m.update, query: { profiles: { findFirst: m.findProfile } } },
}));
vi.mock("@playa-os/db/queries", () => ({
  adminTeamScopeOf: (s: { kind: string; event?: { id: string }; year?: number }) =>
    s.kind === "event" ? { kind: "event", eventId: s.event?.id } : { kind: "annual", year: s.year },
  formatAdminTeamLabel: (names: string[] | undefined) => names?.join(", ") ?? null,
  getAdminTeamNamesByProfile: m.teams,
}));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({ getYearsAttended: vi.fn().mockResolvedValue([2025]) }));
vi.mock("@playa-os/portal-data/participation/member-profile-read", () => ({
  readMemberEventParticipationFields: m.readEvent,
  readMemberYearParticipationFields: m.readYear,
}));
vi.mock("@/lib/member-api-scope", () => ({
  getMemberApiEventScope: m.getMemberApiEventScope,
  isRefusedForArchivedEvent: m.isRefusedForArchivedEvent,
}));
vi.mock("@/lib/write-own-profile", () => ({ writeOwnProfileForScope: m.writeOwnProfileForScope }));

const { EventReadOnlyError, ValidationError } = await import("@playa-os/portal-infra/errors");
const { GET, PATCH } = await import("./route");

const CAMP_YEAR = 2026;
const CLOCK_YEAR = 2031;
const EVENT_SCOPE = { kind: "event", event: { id: "event-a", name: "Burn A" }, year: CAMP_YEAR };
const ANNUAL_SCOPE = { kind: "annual", year: CAMP_YEAR };
const ACTOR = { orgId: "org-1", profileId: "member-1" };

/** Every participation field the route accepted before the shared writer, with a valid value. */
const CAMP_FIELDS = {
  arrivalDate: "2026-08-24",
  departureDate: "2026-09-02",
  isBuildWeek: true,
  buildArrivalDate: "2026-08-18",
  isStrike: false,
  transportMode: "burner_bus",
  burnerBusArrivalDate: "2026-08-24",
  burnerBusArrivalTime: "10:00",
  containerService: "playa-box",
  containerItemCount: 2,
  containerShippingNotes: "two bins",
  wantsBikeRental: true,
  bikeTypePreference: "pedal",
  cookOrCleanPreference: "cook",
} as const;

function request(method: "GET" | "PATCH", body?: unknown): NextRequest {
  return new Request("https://camp.playaos.app/api/member/profile", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as unknown as NextRequest;
}
const patch = (body: unknown) => PATCH(request("PATCH", body));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(`${CLOCK_YEAR}-03-01T12:00:00Z`));
  m.getAuthenticatedUser
    .mockReset()
    .mockResolvedValue({ user: { id: "member-1", orgId: "org-1", role: "member" }, error: null });
  m.getMemberApiEventScope.mockReset().mockResolvedValue(EVENT_SCOPE);
  m.isRefusedForArchivedEvent.mockReset().mockResolvedValue(false);
  m.writeOwnProfileForScope.mockReset().mockResolvedValue({ preEdit: undefined, writtenKeys: [] });
  m.readEvent.mockReset().mockResolvedValue({ arrivalDate: "2026-08-24", ticketStatus: "have_ticket" });
  m.readYear.mockReset().mockResolvedValue(null);
  m.findProfile.mockReset().mockResolvedValue({ id: "member-1", name: "River Camper", phone: "555" });
  m.teams.mockReset().mockResolvedValue(new Map([["member-1", ["Kitchen"]]]));
  m.where.mockReset().mockResolvedValue(undefined);
  m.set.mockReset().mockReturnValue({ where: m.where });
  m.update.mockReset().mockReturnValue({ set: m.set });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("GET /api/member/profile request scope", () => {
  it("reads the scope event's participation and admin teams", async () => {
    const res = await GET(request("GET"));
    expect(res.status).toBe(200);
    expect(m.readEvent).toHaveBeenCalledWith({ orgId: "org-1", profileId: "member-1", eventId: "event-a" }, CAMP_YEAR, {
      memberVisibleOnly: true,
    });
    expect(m.readYear).not.toHaveBeenCalled();
    expect(m.teams).toHaveBeenCalledWith("org-1", { kind: "event", eventId: "event-a" }, ["member-1"]);
    expect(m.getMemberApiEventScope).toHaveBeenCalledWith(expect.anything(), "read_description");
    const { data } = await res.json();
    expect(data).toMatchObject({
      isAttendingThisYear: true,
      arrivalDate: "2026-08-24",
      ticketStatus: "have_ticket",
      departureDate: null,
      adminTitle: "Kitchen",
    });
  });

  it("reads the configured year's annual row on the annual path, not the clock year", async () => {
    m.getMemberApiEventScope.mockResolvedValue(ANNUAL_SCOPE);
    const { data } = await (await GET(request("GET"))).json();
    expect(m.readYear).toHaveBeenCalledWith({ orgId: "org-1", profileId: "member-1", year: CAMP_YEAR });
    expect(m.teams).toHaveBeenCalledWith("org-1", { kind: "annual", year: CAMP_YEAR }, ["member-1"]);
    expect(data.isAttendingThisYear).toBe(false);
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year without reading the profile", async () => {
    m.getMemberApiEventScope.mockResolvedValue({
      kind: "event_required",
      year: CAMP_YEAR,
      candidates: [{ id: "event-a" }, { id: "event-b" }],
    });
    const res = await GET(request("GET"));
    expect(res.status).toBe(409);
    expect((await res.json()).details.candidates).toHaveLength(2);
    expect(m.findProfile).not.toHaveBeenCalled();
  });

  it("returns the profile with no participation values when the camp has no configured year", async () => {
    m.getMemberApiEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    const res = await GET(request("GET"));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ phone: "555", isAttendingThisYear: false, arrivalDate: null });
    expect(m.readEvent).not.toHaveBeenCalled();
    expect(m.readYear).not.toHaveBeenCalled();
    expect(m.teams).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/member/profile request scope", () => {
  it("writes the profile and the scope event's participation through the shared writer", async () => {
    const res = await patch({ phone: "555-0101", name: "River Q Camper", ...CAMP_FIELDS });
    expect(res.status).toBe(200);
    expect(m.getMemberApiEventScope).toHaveBeenCalledWith(expect.anything(), "read_description");
    expect(m.writeOwnProfileForScope).toHaveBeenCalledWith(
      ACTOR,
      EVENT_SCOPE,
      { phone: "555-0101", firstName: "River", lastName: "Q Camper" },
      CAMP_FIELDS,
    );
    expect(m.update).not.toHaveBeenCalled();
  });

  it("writes the configured year on the annual path", async () => {
    m.getMemberApiEventScope.mockResolvedValue(ANNUAL_SCOPE);
    await patch({ arrivalDate: "2026-08-24" });
    expect(m.writeOwnProfileForScope).toHaveBeenCalledWith(ACTOR, ANNUAL_SCOPE, {}, { arrivalDate: "2026-08-24" });
  });

  it.each([
    ["a phone-only body", { phone: "555-0101" }, { phone: "555-0101" }],
    ["an empty body", {}, null],
  ])("saves %s on the annual path without creating the year's row (#2441 review)", async (_label, body, saved) => {
    m.getMemberApiEventScope.mockResolvedValue(ANNUAL_SCOPE);
    expect((await patch(body)).status).toBe(200);
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
    if (saved) expect(m.set).toHaveBeenCalledWith(saved);
    else expect(m.update).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year and writes nothing", async () => {
    m.getMemberApiEventScope.mockResolvedValue({ kind: "event_required", year: CAMP_YEAR, candidates: [] });
    const res = await patch({ phone: "555-0101" });
    expect(res.status).toBe(409);
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });

  it("answers 403 read-only for an archived event the scope refused", async () => {
    m.getMemberApiEventScope.mockResolvedValue({ kind: "event_not_found" });
    m.isRefusedForArchivedEvent.mockResolvedValue(true);
    const res = await patch({ phone: "555-0101" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: EventReadOnlyError.MESSAGE });
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
  });

  it("answers 403 when the writer refuses an archived event", async () => {
    m.writeOwnProfileForScope.mockRejectedValue(new EventReadOnlyError());
    expect((await patch({ arrivalDate: "2026-08-24" })).status).toBe(403);
  });

  it("answers 400 when the member is not registered for the event", async () => {
    m.writeOwnProfileForScope.mockRejectedValue(new ValidationError("You aren't registered for this event"));
    const res = await patch({ arrivalDate: "2026-08-24" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "You aren't registered for this event" });
  });

  it("saves profile fields alone when the camp has no configured year", async () => {
    m.getMemberApiEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    expect((await patch({ phone: "555-0101" })).status).toBe(200);
    expect(m.set).toHaveBeenCalledWith({ phone: "555-0101" });
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
  });

  it("refuses participation fields when the camp has no configured year", async () => {
    m.getMemberApiEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    const res = await patch({ phone: "555-0101", arrivalDate: "2026-08-24" });
    expect(res.status).toBe(400);
    expect(m.update).not.toHaveBeenCalled();
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/member/profile date validation", () => {
  it.each([
    ["arrivalDate", "2026-9-30"],
    ["departureDate", "2026-02-31"],
    ["buildArrivalDate", "08/20/2026"],
    ["burnerBusArrivalDate", "2026-8-22"],
  ])("refuses a non-canonical %s with 400 and writes nothing", async (field, value) => {
    // Act
    const response = await patch({ [field]: value });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Use a date in YYYY-MM-DD form" });
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });

  it("refuses an inverted pair sent together with 400 and writes nothing (playa-0i3qp.11.2.36)", async () => {
    const response = await patch({ arrivalDate: "2026-09-01", departureDate: "2026-08-25" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Arrival date must be on or before departure date" });
    expect(m.writeOwnProfileForScope).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });
});
