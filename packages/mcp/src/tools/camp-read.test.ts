import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolExtra } from "./account-auth";

const mockListUserCamps = vi.fn();
const mockAbilityFindMany = vi.fn();
const mockListProfiles = vi.fn();
const mockListShifts = vi.fn();
const mockGetResolvedPackingList = vi.fn();
const mockListContainersWithCounts = vi.fn();
const mockGetActiveYear = vi.fn<(orgId: string) => Promise<{ year: number } | null>>(async () => ({ year: 2026 }));
const mockResolveEventScope = vi.fn();
const mockGetEventCampYear = vi.fn();
vi.mock("@playa-os/db", () => ({
  listUserCamps: (...a: unknown[]) => mockListUserCamps(...a),
  dbAdmin: { query: { orgAbilities: { findMany: (...a: unknown[]) => mockAbilityFindMany(...a) } } },
  orgAbilities: { orgId: "org_id", role: "role" },
  listProfiles: (...a: unknown[]) => mockListProfiles(...a),
  listShifts: (...a: unknown[]) => mockListShifts(...a),
  getResolvedPackingList: (...a: unknown[]) => mockGetResolvedPackingList(...a),
  listContainersWithCounts: (...a: unknown[]) => mockListContainersWithCounts(...a),
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"] as const,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (orgId: string) => mockGetActiveYear(orgId),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...a: unknown[]) => mockResolveEventScope(...a),
  getEventCampYear: (...a: unknown[]) => mockGetEventCampYear(...a),
}));

import {
  AMBIGUOUS_YEAR,
  ANNUAL_YEAR,
  EVENT,
  FOREIGN_EVENT_ID,
  mockEventCampYear,
  mockEventScope,
} from "./__fixtures__/event-scope";
import { registerCampReadTools } from "./camp-read";

type ToolResult = { content: Array<{ text: string }>; isError?: boolean };

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerCampReadTools(server);
  return server;
}

function callTool(
  server: McpServer,
  name: string,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<ToolResult> {
  const handlers = (
    server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<ToolResult> }>;
    }
  )._registeredTools;
  return handlers[name].handler(args, extra);
}

const USER = "11111111-1111-4111-8111-111111111111";
const AUTHED = { http: { authInfo: { scopes: ["public:write"], extra: { supabaseUserId: USER } } } };

// Admin's seeded rows: `manage` on Member + Shift covers every action (incl. read).
const ADMIN_RULES = [
  { action: "manage", subject: "Member" },
  { action: "manage", subject: "Shift" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockListUserCamps.mockResolvedValue({
    camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "admin" }],
    isPlatformAdmin: false,
  });
  mockAbilityFindMany.mockResolvedValue(ADMIN_RULES);
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockResolveEventScope.mockImplementation(mockEventScope);
  mockGetEventCampYear.mockReset().mockImplementation(mockEventCampYear);
});

describe("playaos_camp_members", () => {
  it("errors (does not query) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_camp_members", { orgSlug: "waffles" }, {});
    expect(r.isError).toBe(true);
    expect(mockListProfiles).not.toHaveBeenCalled();
  });

  it("rejects a camp the caller has no profile in", async () => {
    const r = await callTool(makeServer(), "playaos_camp_members", { orgSlug: "other-camp" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockListProfiles).not.toHaveBeenCalled();
  });

  it("fails closed (does not query) on a blank orgSlug", async () => {
    const r = await callTool(makeServer(), "playaos_camp_members", { orgSlug: "  " }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockListProfiles).not.toHaveBeenCalled();
  });

  it("denies (does not query) when the caller's role can't read members", async () => {
    // A plain member is NOT granted `read Member`.
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift" }]);
    const r = await callTool(makeServer(), "playaos_camp_members", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockListProfiles).not.toHaveBeenCalled();
  });

  it("returns a shaped roster (no bio/photo/socials) for an authorized caller", async () => {
    mockListProfiles.mockResolvedValue([
      {
        id: "p1",
        firstName: "Ada",
        lastName: "Lovelace",
        name: "Ada Lovelace",
        email: "ada@example.io",
        role: "member",
        status: "active",
        playaName: "Sparky",
        yearJoined: 2019,
        bio: "SECRET-BIO",
        socialMedia: { instagram: "@ada" },
        profilePhotoPath: "photos/ada.jpg",
      },
    ]);
    const r = await callTool(makeServer(), "playaos_camp_members", { orgSlug: "waffles" }, AUTHED);
    expect(mockListProfiles).toHaveBeenCalledWith("org-1", expect.objectContaining({ limit: expect.any(Number) }));
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.content[0].text);
    expect(out.members[0]).toEqual({
      id: "p1",
      name: "Ada Lovelace",
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.io",
      role: "member",
      status: "active",
      playaName: "Sparky",
      yearJoined: 2019,
    });
    expect(r.content[0].text).not.toContain("SECRET-BIO");
    expect(r.content[0].text).not.toContain("photos/ada.jpg");
  });

  it("sanitizes a DB error", async () => {
    mockListProfiles.mockRejectedValueOnce(new Error("boom: secret connstring"));
    const r = await callTool(makeServer(), "playaos_camp_members", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });
});

describe("playaos_camp_shifts", () => {
  it("errors (does not query) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, {});
    expect(r.isError).toBe(true);
    expect(mockListShifts).not.toHaveBeenCalled();
  });

  it("fails closed (does not query) on a blank orgSlug", async () => {
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "  " }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockListShifts).not.toHaveBeenCalled();
  });

  it("denies (does not query) when the caller's role can't read shifts", async () => {
    // An applicant is only granted `read Announcement`.
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Announcement" }]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockListShifts).not.toHaveBeenCalled();
  });

  it("allows a plain member to read shifts", async () => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "member" }],
      isPlatformAdmin: false,
    });
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift" }]);
    mockListShifts.mockResolvedValue([]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(mockListShifts).toHaveBeenCalledWith("org-1", expect.objectContaining({ limit: expect.any(Number) }));
  });

  it("returns a compact shift list (type name + signup count, no signup PII)", async () => {
    mockListShifts.mockResolvedValue([
      {
        id: "s1",
        shiftDate: "2026-08-30",
        year: 2026,
        startTime: "09:00",
        endTime: "12:00",
        eventId: EVENT.id,
        maxSlots: 6,
        isPublished: true,
        shiftType: { id: "t1", name: "Kitchen", description: "d" },
        shiftSignups: [
          { id: "sg1", userId: "USER-A", status: "confirmed", role: null },
          { id: "sg2", userId: "USER-B", status: "confirmed", role: null },
        ],
      },
    ]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.content[0].text);
    expect(out.shifts[0]).toEqual({
      id: "s1",
      shiftDate: "2026-08-30",
      year: 2026,
      eventId: EVENT.id,
      startTime: "09:00",
      endTime: "12:00",
      maxSlots: 6,
      isPublished: true,
      shiftType: "Kitchen",
      signupCount: 2,
    });
    expect(r.content[0].text).not.toContain("USER-A");
  });

  it("tolerates a shift with no shift type", async () => {
    mockListShifts.mockResolvedValue([
      {
        id: "s2",
        shiftDate: "2026-08-31",
        year: 2026,
        startTime: "13:00",
        endTime: "15:00",
        maxSlots: 4,
        isPublished: false,
        shiftType: null,
        shiftSignups: [],
      },
    ]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.content[0].text);
    expect(out.shifts[0].shiftType).toBeNull();
    expect(out.shifts[0].signupCount).toBe(0);
  });

  it("with neither eventId nor year reads the whole schedule without a scope", async () => {
    mockListShifts.mockResolvedValue([]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, AUTHED);
    expect(JSON.parse(r.content[0].text).scope).toBeUndefined();
    expect(mockResolveEventScope).not.toHaveBeenCalled();
    expect(mockListShifts).toHaveBeenCalledWith("org-1", { limit: expect.any(Number) });
  });

  it("filters to one event for eventId and labels the scope", async () => {
    mockListShifts.mockResolvedValue([]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles", eventId: EVENT.id }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(r.content[0].text).scope).toMatchObject({ kind: "event", eventId: EVENT.id });
    expect(mockListShifts).toHaveBeenCalledWith("org-1", { eventId: EVENT.id, limit: expect.any(Number) });
  });

  it("keeps only year-scoped shifts for a year with no event", async () => {
    mockListShifts.mockResolvedValue([]);
    await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles", year: ANNUAL_YEAR }, AUTHED);
    expect(mockListShifts).toHaveBeenCalledWith("org-1", {
      year: ANNUAL_YEAR,
      annualOnly: true,
      limit: expect.any(Number),
    });
  });

  it.each([
    ["an ambiguous year", { year: AMBIGUOUS_YEAR }, "EVENT_REQUIRED"],
    ["a foreign eventId", { eventId: FOREIGN_EVENT_ID }, "NOT_FOUND"],
    ["an out-of-range year", { year: 1999 }, "VALIDATION"],
  ])("rejects %s without querying", async (_label, scope, code) => {
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles", ...scope }, AUTHED);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0].text).code).toBe(code);
    expect(mockListShifts).not.toHaveBeenCalled();
  });

  describe("draft events for a non-admin member", () => {
    beforeEach(() => {
      mockListUserCamps.mockResolvedValue({
        camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "member" }],
        isPlatformAdmin: false,
      });
      mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift" }]);
    });

    it("answers NOT_FOUND for a draft eventId or a year matching only a draft", async () => {
      mockResolveEventScope.mockResolvedValue({ status: "event", event: { ...EVENT, status: "draft" } });
      for (const scope of [{ eventId: EVENT.id }, { year: 2026 }]) {
        const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles", ...scope }, AUTHED);
        expect(r.isError).toBe(true);
        expect(JSON.parse(r.content[0].text).code).toBe("NOT_FOUND");
        expect(r.content[0].text).not.toContain(EVENT.name);
      }
      expect(mockListShifts).not.toHaveBeenCalled();
    });

    it("leaves draft events out of the EVENT_REQUIRED candidates", async () => {
      const draft = { ...EVENT, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "Secret draft", status: "draft" };
      mockResolveEventScope.mockResolvedValue({
        status: "event_required",
        year: AMBIGUOUS_YEAR,
        candidates: [EVENT, draft],
      });
      const r = await callTool(
        makeServer(),
        "playaos_camp_shifts",
        { orgSlug: "waffles", year: AMBIGUOUS_YEAR },
        AUTHED,
      );
      const body = JSON.parse(r.content[0].text);
      expect(body.code).toBe("EVENT_REQUIRED");
      expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual([EVENT.id]);
      expect(r.content[0].text).not.toContain("Secret draft");
      expect(body.error).not.toContain("more than one");
    });

    it("answers NOT_FOUND, not a year mismatch, for a draft eventId with a wrong year", async () => {
      mockResolveEventScope.mockImplementation(async ({ year }: { year?: number }) =>
        year === undefined
          ? { status: "event", event: { ...EVENT, status: "draft" } }
          : { status: "year_mismatch", eventId: EVENT.id, year },
      );
      const r = await callTool(
        makeServer(),
        "playaos_camp_shifts",
        { orgSlug: "waffles", eventId: EVENT.id, year: ANNUAL_YEAR },
        AUTHED,
      );
      expect(JSON.parse(r.content[0].text).code).toBe("NOT_FOUND");
      expect(mockListShifts).not.toHaveBeenCalled();
    });

    it("keeps VALIDATION for a visible eventId with a wrong year", async () => {
      mockResolveEventScope.mockImplementation(async ({ year }: { year?: number }) =>
        year === undefined ? { status: "event", event: EVENT } : { status: "year_mismatch", eventId: EVENT.id, year },
      );
      const r = await callTool(
        makeServer(),
        "playaos_camp_shifts",
        { orgSlug: "waffles", eventId: EVENT.id, year: ANNUAL_YEAR },
        AUTHED,
      );
      expect(JSON.parse(r.content[0].text).code).toBe("VALIDATION");
    });

    it("answers NOT_FOUND when every candidate is a draft", async () => {
      mockResolveEventScope.mockResolvedValue({
        status: "event_required",
        year: AMBIGUOUS_YEAR,
        candidates: [
          { ...EVENT, status: "draft" },
          { ...EVENT, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", status: "draft" },
        ],
      });
      const r = await callTool(
        makeServer(),
        "playaos_camp_shifts",
        { orgSlug: "waffles", year: AMBIGUOUS_YEAR },
        AUTHED,
      );
      expect(JSON.parse(r.content[0].text).code).toBe("NOT_FOUND");
    });
  });

  it("shows a draft event to an admin", async () => {
    mockResolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...EVENT, status: "draft" } });
    mockListShifts.mockResolvedValue([]);
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles", eventId: EVENT.id }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(mockListShifts).toHaveBeenCalledWith("org-1", { eventId: EVENT.id, limit: expect.any(Number) });
  });

  it("sanitizes a DB error", async () => {
    mockListShifts.mockRejectedValueOnce(new Error("boom: secret connstring"));
    const r = await callTool(makeServer(), "playaos_camp_shifts", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });
});

describe("playaos_camp_packing_list", () => {
  it("errors (does not query) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "waffles" }, {});
    expect(r.isError).toBe(true);
    expect(mockGetResolvedPackingList).not.toHaveBeenCalled();
  });

  it("rejects a camp the caller has no profile in (wrong-org deny)", async () => {
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "other-camp" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockGetResolvedPackingList).not.toHaveBeenCalled();
  });

  it("fails closed (does not query) on a blank orgSlug", async () => {
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "  " }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockGetResolvedPackingList).not.toHaveBeenCalled();
  });

  it("returns the camp-composed packing list for a member", async () => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "member" }],
      isPlatformAdmin: false,
    });
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift" }]);
    mockGetResolvedPackingList.mockResolvedValue([
      {
        slug: "water/bottle",
        name: "Water bottle",
        category: "water",
        notes: null,
        status: "need",
        layer: "base",
        containerId: null,
        containerName: null,
      },
      {
        slug: "camp:abc",
        name: "Camp tarp",
        category: "shelter",
        notes: "camp provides",
        status: "camp_has",
        layer: "camp",
        containerId: null,
        containerName: null,
      },
    ]);
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith({
      supabaseUserId: USER,
      orgId: "org-1",
      year: 2026,
      // The active year 2026 has one event, so the shelter filter reads that event's assignment.
      shelterScope: { kind: "event", eventId: EVENT.id },
      shelter: null,
    });
    expect(mockGetActiveYear).toHaveBeenCalledWith("org-1");
    const out = JSON.parse(r.content[0].text);
    expect(out.orgSlug).toBe("waffles");
    expect(out.year).toBe(2026);
    expect(out.total).toBe(2);
    expect(out.items[1].slug).toBe("camp:abc");
  });

  it("sanitizes a DB error", async () => {
    mockGetResolvedPackingList.mockRejectedValueOnce(new Error("boom: secret connstring"));
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });
});

describe("playaos_camp_bins", () => {
  it("errors (does not query) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_camp_bins", { orgSlug: "waffles" }, {});
    expect(r.isError).toBe(true);
    expect(mockListContainersWithCounts).not.toHaveBeenCalled();
  });

  it("rejects a camp the caller has no profile in (wrong-org deny)", async () => {
    const r = await callTool(makeServer(), "playaos_camp_bins", { orgSlug: "other-camp" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(mockListContainersWithCounts).not.toHaveBeenCalled();
  });

  it("returns packing bins for a member of the camp", async () => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "member" }],
      isPlatformAdmin: false,
    });
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift" }]);
    mockListContainersWithCounts.mockResolvedValue([
      { id: "c1", name: "Blue tote", type: "tote", size: "27gal", notes: "kitchen", itemCount: 3 },
    ]);
    const r = await callTool(makeServer(), "playaos_camp_bins", { orgSlug: "waffles", year: 2026 }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(mockListContainersWithCounts).toHaveBeenCalledWith(USER, 2026);
    const out = JSON.parse(r.content[0].text);
    expect(out).toEqual({
      orgSlug: "waffles",
      scope: { kind: "annual", year: 2026, eventId: null },
      year: 2026,
      bins: [{ id: "c1", name: "Blue tote", type: "tote", size: "27gal", description: "kitchen", itemCount: 3 }],
    });
  });

  it("sanitizes a DB error", async () => {
    mockListContainersWithCounts.mockRejectedValueOnce(new Error("boom: secret connstring"));
    const r = await callTool(makeServer(), "playaos_camp_bins", { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });
});

describe.each([
  ["playaos_camp_packing_list", () => mockGetResolvedPackingList],
  ["playaos_camp_bins", () => mockListContainersWithCounts],
] as const)("%s event scope (ADR-132)", (tool, reader) => {
  beforeEach(() => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "member" }],
      isPlatformAdmin: false,
    });
    reader().mockResolvedValue([]);
  });

  it("reads the event's year for eventId", async () => {
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles", eventId: EVENT.id }, AUTHED);
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.content[0].text);
    expect(out.year).toBe(2026);
    expect(out.scope).toMatchObject({ kind: "event", eventId: EVENT.id, year: 2026 });
    expect(mockGetActiveYear).not.toHaveBeenCalled();
  });

  it("keeps the annual read for a year with no event", async () => {
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles", year: ANNUAL_YEAR }, AUTHED);
    const out = JSON.parse(r.content[0].text);
    expect(out.year).toBe(ANNUAL_YEAR);
    expect(out.scope).toEqual({ kind: "annual", year: ANNUAL_YEAR, eventId: null });
  });

  it("reads a year shared by several events directly: the data is year-keyed", async () => {
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles", year: AMBIGUOUS_YEAR }, AUTHED);
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.content[0].text);
    expect(out.year).toBe(AMBIGUOUS_YEAR);
    expect(out.scope).toEqual({ kind: "annual", year: AMBIGUOUS_YEAR, eventId: null });
    // The packing list resolves the year once more, only to pick its shelter scope (playa-0i3qp.11.5.12).
    if (tool === "playaos_camp_bins") expect(mockResolveEventScope).not.toHaveBeenCalled();
  });

  it("defaults to the active camp year even when several events share it", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: AMBIGUOUS_YEAR });
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(r.content[0].text).year).toBe(AMBIGUOUS_YEAR);
  });

  it("rejects an out-of-range year with VALIDATION, without reading", async () => {
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles", year: 1999 }, AUTHED);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0].text).code).toBe("VALIDATION");
    expect(reader()).not.toHaveBeenCalled();
  });

  it("hides a draft eventId from a member with NOT_FOUND, without reading", async () => {
    mockResolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...EVENT, status: "draft" } });
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles", eventId: EVENT.id }, AUTHED);
    expect(r.isError).toBe(true);
    const body = JSON.parse(r.content[0].text);
    expect(body.code).toBe("NOT_FOUND");
    expect(r.content[0].text).not.toContain(EVENT.name);
    expect(reader()).not.toHaveBeenCalled();
  });

  it("rejects a foreign eventId with NOT_FOUND, without reading", async () => {
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles", eventId: FOREIGN_EVENT_ID }, AUTHED);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0].text).code).toBe("NOT_FOUND");
    expect(reader()).not.toHaveBeenCalled();
  });

  it("fails with VALIDATION instead of using the calendar year when no camp year is active", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const r = await callTool(makeServer(), tool, { orgSlug: "waffles" }, AUTHED);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0].text)).toMatchObject({
      code: "VALIDATION",
      error: "Specify eventId or year: no active camp year is configured",
    });
    expect(reader()).not.toHaveBeenCalled();
  });
});

// playa-0i3qp.11.5.12: the year-keyed scope answers "annual" for every year-only call, so the shelter
// scope is resolved again. No year with an event may land on the annual branch.
describe("playaos_camp_packing_list shelter scope", () => {
  beforeEach(() => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "member" }],
      isPlatformAdmin: false,
    });
    mockGetResolvedPackingList.mockResolvedValue([]);
  });

  it.each([
    ["an eventId", { eventId: EVENT.id }, { kind: "event", eventId: EVENT.id }],
    ["a year with one event", { year: 2026 }, { kind: "event", eventId: EVENT.id }],
    ["a year with no event", { year: ANNUAL_YEAR }, { kind: "annual", year: ANNUAL_YEAR }],
    ["a year shared by several events", { year: AMBIGUOUS_YEAR }, { kind: "none" }],
  ])("maps %s to its shelter scope", async (_label, params, shelterScope) => {
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "waffles", ...params }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(expect.objectContaining({ shelterScope }));
  });

  it("keeps the explicit shelter when the year names no one event", async () => {
    await callTool(
      makeServer(),
      "playaos_camp_packing_list",
      { orgSlug: "waffles", year: AMBIGUOUS_YEAR, shelter: "rv" },
      AUTHED,
    );
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(
      expect.objectContaining({ shelterScope: { kind: "none" }, shelter: "rv" }),
    );
  });

  it("reads no assignment when a member's year-only call matches a draft event", async () => {
    mockResolveEventScope.mockResolvedValue({ status: "event", event: { ...EVENT, status: "draft" } });
    const r = await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "waffles", year: 2026 }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(
      expect.objectContaining({ shelterScope: { kind: "none" } }),
    );
  });

  it("lets an admin's year-only call read a draft event's assignment", async () => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "admin" }],
      isPlatformAdmin: false,
    });
    mockResolveEventScope.mockResolvedValue({ status: "event", event: { ...EVENT, status: "draft" } });
    await callTool(makeServer(), "playaos_camp_packing_list", { orgSlug: "waffles", year: 2026 }, AUTHED);
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(
      expect.objectContaining({ shelterScope: { kind: "event", eventId: EVENT.id } }),
    );
  });
});
