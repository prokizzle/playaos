import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolExtra } from "./account-auth";

const mockListUserCamps = vi.fn();
const mockAbilityFindMany = vi.fn();
const mockListProfiles = vi.fn();
const mockListShifts = vi.fn();
const mockGetResolvedPackingList = vi.fn();
const mockListContainersWithCounts = vi.fn();
const mockGetActiveCampYear = vi.fn<(orgId: string) => Promise<number>>(async () => 2026);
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
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: (orgId: string) => mockGetActiveCampYear(orgId),
}));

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
      shelter: null,
    });
    expect(mockGetActiveCampYear).toHaveBeenCalledWith("org-1");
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
