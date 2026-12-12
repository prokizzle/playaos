import type { NextRequest } from "next/server";

import type { AuthenticatedUserResult } from "@playa-os/portal-infra/api/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Off-contract auth result: the route must still answer 401 if the helper ever returns neither a user nor an error. */
const NO_USER_NO_ERROR = { user: null, error: null } as unknown as AuthenticatedUserResult;

// --- Mocks ---

const mockQueryProfilesFindFirst = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();
const mockGetCampYear = vi.fn();
const mockGetYearsAttended = vi.fn();
const mockGetAdminTeamNamesByProfile = vi.fn();

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

const mockCaptureException = vi.fn();
vi.mock("@sentry/nextjs", () => ({
  captureException: mockCaptureException,
  addBreadcrumb: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockQueryProfilesFindFirst(...args) },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

// getAdminTeamNamesByProfile/formatAdminTeamLabel (packages/db/src/queries/admin-teams.ts) import
// dbAdmin via a relative "../client" path within @playa-os/db, not the "@playa-os/db/client"
// specifier mocked above — that alias mock doesn't intercept the internal relative import, so
// without mocking this module directly the real createDb() runs and throws on a missing
// DATABASE_URL in the test environment.
vi.mock("@/lib/scope-team-names", () => ({
  getScopeTeamNamesByProfile: (...args: unknown[]) => mockGetAdminTeamNamesByProfile(...args),
}));
vi.mock("@playa-os/db/queries", () => ({
  formatAdminTeamLabel: (names: string[] | undefined) => (names && names.length > 0 ? names.join(", ") : null),
}));

vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  getYearsAttended: (...args: unknown[]) => mockGetYearsAttended(...args),
}));

const { mockDeleteOrgProfile, mockUpdateOrgProfileStatus } = vi.hoisted(() => ({
  mockDeleteOrgProfile: vi.fn(),
  mockUpdateOrgProfileStatus: vi.fn(),
}));
vi.mock("@playa-os/portal-data/members/update-profile-status", () => ({
  updateOrgProfileStatus: mockUpdateOrgProfileStatus,
}));
vi.mock("@playa-os/portal-data/members/delete-profile", () => ({ deleteOrgProfile: mockDeleteOrgProfile }));
// The request's event scope (playa-0i3qp.11.2.20): default the annual 2031 path.
const ANNUAL_SCOPE = { kind: "annual", year: 2031 } as const;
const EVENT_SCOPE = { kind: "event", event: { id: "event-a" }, year: 2031 } as const;
const { mockGetRequestEventScope, mockWriteScopeFields, mockReadEventFields } = vi.hoisted(() => ({
  mockGetRequestEventScope: vi.fn(),
  mockWriteScopeFields: vi.fn(),
  mockReadEventFields: vi.fn(),
}));
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: (...args: unknown[]) => mockGetRequestEventScope(...args),
}));
vi.mock("@/lib/write-rendered-scope", () => ({
  writeScopeFields: (...args: unknown[]) => mockWriteScopeFields(...args),
}));
// The detail read goes through the member profile page's readers (scope-participation.ts); the
// year reader routes to mockGetCampYear so the annual assertions name the year read.
vi.mock("@playa-os/portal-data/participation/member-profile-read", () => ({
  readMemberEventParticipationFields: (...args: unknown[]) => mockReadEventFields(...args),
  readMemberYearParticipationFields: (ids: { orgId: string; profileId: string; year: number }) =>
    mockGetCampYear(ids.profileId, ids.year, ids.orgId),
}));

beforeEach(() => {
  mockGetRequestEventScope.mockReset().mockResolvedValue(ANNUAL_SCOPE);
  mockWriteScopeFields.mockReset().mockResolvedValue(undefined);
  mockReadEventFields.mockReset().mockResolvedValue(null);
  mockUpdateOrgProfileStatus.mockReset().mockResolvedValue(undefined);
});

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { ConflictError, EventReadOnlyError, NotFoundError } = await import("@playa-os/portal-infra/errors/errors");
const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
const { ContractError } = await import("@playa-os/portal-data/contracts");
const { GET, PATCH, DELETE } = await import("./route");

const MEMBER_ID = "00000000-0000-4000-8000-000000000001";

function makeRequest(method: string, body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request(`http://localhost/api/admin/members/${MEMBER_ID}`, init) as unknown as NextRequest;
}

function mockAdminAuth(adminId = "admin-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: adminId,
      role: "admin",
      orgId: "org-1",
      email: "admin@example.com",
      name: "Admin User",
      clerkUserId: "clerk-admin-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

function mockSuperAdminAuth(adminId = "super-admin-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: adminId,
      role: "super_admin",
      orgId: "org-1",
      email: "super@example.com",
      name: "Super Admin",
      clerkUserId: "clerk-super-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

const promiseParams = Promise.resolve({ id: MEMBER_ID });

const sampleProfile = {
  id: MEMBER_ID,
  name: "Test User",
  firstName: "Test",
  lastName: "User",
  email: "test@example.com",
  phone: "555-1234",
  role: "member",
  status: "active",
  adminRoles: null,
  playaName: "Waffles",
  bio: "Test bio",
  profilePhotoPath: null,
  dietaryRestrictions: [],
  otherAllergies: null,
  hasEpipen: false,
  tshirtSize: "M",
  socialMedia: null,
  showSocialsInDirectory: false,
  directoryNameDisplay: "name",
  emergencyContactName: "Jane User",
  emergencyContactRelationship: "Spouse",
  emergencyContactPhone: "555-5678",
  homeCity: "San Francisco",
  birthday: "1990-01-15",
  teamInterests: ["kitchen"],
  invitedAt: null,
  createdAt: "2026-01-01",
};

const sampleCampYear = {
  arrivalDate: "2026-08-25",
  departureDate: "2026-09-02",
  arrivalTime: null,
  departureTime: null,
  transportMode: "personal_vehicle",
  isBuildWeek: false,
  buildArrivalDate: null,
  isStrike: false,
  wantsBikeRental: false,
  bikeTypePreference: null,
  cookOrCleanPreference: null,
  ticketStatus: null,
  ticketConfirmationNumber: null,
};

// =============================================================================
// GET /api/admin/members/:id
// =============================================================================

describe("GET /api/admin/members/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminTeamNamesByProfile.mockResolvedValue(new Map());
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(403);
  });

  it("returns 404 if member not found", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    mockGetCampYear.mockResolvedValue(null);
    mockGetYearsAttended.mockResolvedValue([]);

    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("returns 401 with fallback message when user is null and error is also null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when an exception is thrown", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockRejectedValue(new Error("DB error"));
    mockGetCampYear.mockResolvedValue(null);
    mockGetYearsAttended.mockResolvedValue([]);

    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch member");
  });

  it("returns member with null camp year fields when campYear is undefined", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(sampleProfile);
    mockGetCampYear.mockResolvedValue(undefined);
    mockGetYearsAttended.mockResolvedValue([]);

    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isAttendingThisYear).toBe(false);
    expect(body.arrivalDate).toBeNull();
    expect(body.departureDate).toBeNull();
    expect(body.transportMode).toBeNull();
    expect(body.wantsBikeRental).toBeNull();
    expect(body.ticketStatus).toBeNull();
  });

  it("returns full member profile", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(sampleProfile);
    mockGetCampYear.mockResolvedValue(sampleCampYear);
    mockGetYearsAttended.mockResolvedValue([2024, 2025]);

    const res = await GET(makeRequest("GET"), { params: promiseParams });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.id).toBe(MEMBER_ID);
    expect(body.firstName).toBe("Test");
    expect(body.playaName).toBe("Waffles");
    expect(body.emergencyContactName).toBe("Jane User");
    expect(body.yearsAttended).toEqual([2024, 2025]);
    // The annual scope's year, not the clock (playa-0i3qp.11.2.20).
    expect(mockGetCampYear).toHaveBeenCalledWith(MEMBER_ID, 2031, "org-1");
    expect(mockGetAdminTeamNamesByProfile).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2031 }, [MEMBER_ID]);
  });

  it("reads the member's participation in the request's event", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(sampleProfile);
    mockGetRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockReadEventFields.mockResolvedValue({ attendanceResponse: "attending", arrivalDate: "2031-08-20" });
    mockGetYearsAttended.mockResolvedValue([]);

    const res = await GET(makeRequest("GET"), { params: promiseParams });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.isAttendingThisYear).toBe(true);
    expect(body.arrivalDate).toBe("2031-08-20");
    expect(mockReadEventFields).toHaveBeenCalledWith(
      { orgId: "org-1", eventId: "event-a", profileId: MEMBER_ID },
      2031,
    );
    expect(mockGetCampYear).not.toHaveBeenCalled();
  });

  it("titles the member with event A's teams only, when A and B share a year (#2352 review)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(sampleProfile);
    mockGetRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockGetYearsAttended.mockResolvedValue([]);
    // Event A's lookup returns only A's team; a year-keyed lookup would have added B's.
    mockGetAdminTeamNamesByProfile.mockResolvedValue(new Map([[MEMBER_ID, ["A Build"]]]));

    const res = await GET(makeRequest("GET"), { params: promiseParams });

    expect((await res.json()).adminTitle).toBe("A Build");
    expect(mockGetAdminTeamNamesByProfile).toHaveBeenCalledWith("org-1", EVENT_SCOPE, [MEMBER_ID]);
  });

  it("returns 409 EVENT_REQUIRED when the year has several events", async () => {
    mockAdminAuth();
    mockGetRequestEventScope.mockResolvedValue({ kind: "event_required", year: 2031, candidates: [] });

    const res = await GET(makeRequest("GET"), { params: promiseParams });

    expect(res.status).toBe(409);
    expect(mockQueryProfilesFindFirst).not.toHaveBeenCalled();
  });
});

// =============================================================================
// PATCH /api/admin/members/:id
// =============================================================================

describe("PATCH /api/admin/members/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid action", async () => {
    mockAdminAuth();
    const res = await PATCH(makeRequest("PATCH", { action: "invalid" }), { params: promiseParams });
    expect(res.status).toBe(400);
  });

  it("returns 400 for applicant role assignment", async () => {
    mockAdminAuth();
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "applicant" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(400);
  });

  it("returns 404 if member not found", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(404);
  });

  it("updates non-admin role successfully for plain admin", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({
      id: MEMBER_ID,
      role: "member",
      status: "active",
      isDeveloper: false,
    });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("update_role");
    expect(body.role).toBe("member");
  });

  it("prevents non-super_admin from promoting to admin", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({
      id: MEMBER_ID,
      role: "member",
      status: "active",
      isDeveloper: false,
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("prevents non-super_admin from promoting to super_admin", async () => {
    mockAdminAuth(); // regular admin
    mockQueryProfilesFindFirst.mockResolvedValue({
      id: MEMBER_ID,
      role: "member",
      status: "active",
      isDeveloper: false,
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "super_admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("prevents non-super_admin from demoting an admin", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({
      id: MEMBER_ID,
      role: "admin",
      status: "active",
      isDeveloper: false,
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("allows super_admin to promote to admin", async () => {
    mockSuperAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({
      id: MEMBER_ID,
      role: "member",
      status: "active",
      isDeveloper: false,
    });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("update_role");
    expect(body.role).toBe("admin");
  });

  it("allows super_admin to promote to super_admin", async () => {
    mockSuperAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({
      id: MEMBER_ID,
      role: "admin",
      status: "active",
      isDeveloper: false,
    });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "super_admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
  });

  it("updates status through the shared transition and cap enforcement (PORTAL-03)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const res = await PATCH(makeRequest("PATCH", { action: "update_status", status: "inactive" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("update_status");
    expect(mockUpdateOrgProfileStatus).toHaveBeenCalledWith("org-1", MEMBER_ID, "inactive");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns 402 when activating would exceed the plan cap (PORTAL-03)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "pending" });
    mockUpdateOrgProfileStatus.mockRejectedValue(
      new PlanLimitError({ limitName: "members", currentCount: 50, maxAllowed: 50, planName: "Free" }),
    );

    const res = await PATCH(makeRequest("PATCH", { action: "update_status", status: "active" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(402);
  });

  it("returns 400 for a disallowed status transition (PORTAL-03)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "rejected" });
    mockUpdateOrgProfileStatus.mockRejectedValue(new ContractError("Invalid transition", "precondition"));

    const res = await PATCH(makeRequest("PATCH", { action: "update_status", status: "active" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(400);
  });

  it("edits profile fields", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", { action: "edit_profile", firstName: "Updated", playaName: "NewName" }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("edit_profile");
  });

  it("returns 400 for edit_profile with no fields", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const res = await PATCH(makeRequest("PATCH", { action: "edit_profile" }), { params: promiseParams });
    expect(res.status).toBe(400);
  });

  it("returns 403 if not admin", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("returns 401 with fallback message when user is null and error is also null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when an Error is thrown", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockRejectedValue(new Error("DB write failed"));

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB write failed");
  });

  it("returns 500 with default message when non-Error is thrown", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockRejectedValue("string error");

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update member");
  });

  it("edits profile with all optional fields including nullable ones", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        action: "edit_profile",
        firstName: "New",
        lastName: "Name",
        phone: null,
        playaName: null,
        bio: "Updated bio",
      }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    expect(setMock).toHaveBeenCalledWith({
      firstName: "New",
      lastName: "Name",
      phone: null,
      playaName: null,
      bio: "Updated bio",
    });
  });

  it("sets bike interest for a member", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const res = await PATCH(
      makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: true, bikeTypePreference: "ebike" }),
      { params: promiseParams },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("set_bike_interest");
    expect(body.wantsBikeRental).toBe(true);
    expect(body.bikeTypePreference).toBe("ebike");
    expect(mockWriteScopeFields).toHaveBeenCalledWith("org-1", ANNUAL_SCOPE, MEMBER_ID, {
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
  });

  it("clears bike type preference when a member declines bike rental", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const res = await PATCH(makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: false }), {
      params: promiseParams,
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.wantsBikeRental).toBe(false);
    expect(body.bikeTypePreference).toBeNull();
    expect(mockWriteScopeFields).toHaveBeenCalledWith("org-1", ANNUAL_SCOPE, MEMBER_ID, {
      wantsBikeRental: false,
      bikeTypePreference: null,
    });
  });

  it("normalizes bikeTypePreference to null when declining, even if the caller sends one", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });

    const res = await PATCH(
      makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: false, bikeTypePreference: "ebike" }),
      { params: promiseParams },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.bikeTypePreference).toBeNull();
    expect(mockWriteScopeFields).toHaveBeenCalledWith("org-1", ANNUAL_SCOPE, MEMBER_ID, {
      wantsBikeRental: false,
      bikeTypePreference: null,
    });
  });

  it("writes bike interest to the request's event, resolved with the admin's own role", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });
    mockGetRequestEventScope.mockResolvedValue(EVENT_SCOPE);

    const res = await PATCH(makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: true }), {
      params: promiseParams,
    });

    expect(res.status).toBe(200);
    expect(mockGetRequestEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      "manage",
    );
    expect(mockWriteScopeFields).toHaveBeenCalledWith("org-1", EVENT_SCOPE, MEMBER_ID, {
      wantsBikeRental: true,
      bikeTypePreference: null,
    });
  });

  it("returns 404 when the member has no participation in the event", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });
    mockGetRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockWriteScopeFields.mockRejectedValue(new NotFoundError("Event participation", MEMBER_ID));

    const res = await PATCH(makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: true }), {
      params: promiseParams,
    });

    expect(res.status).toBe(404);
  });

  it("returns 403 EVENT_READ_ONLY for bike interest on an archived event", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });
    mockGetRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockWriteScopeFields.mockRejectedValue(new EventReadOnlyError("evt-archived"));

    const res = await PATCH(makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: true }), {
      params: promiseParams,
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
  });

  it("returns 409 EVENT_REQUIRED for bike interest when the year has several events", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "member", status: "active" });
    mockGetRequestEventScope.mockResolvedValue({ kind: "event_required", year: 2031, candidates: [] });

    const res = await PATCH(makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: true }), {
      params: promiseParams,
    });

    expect(res.status).toBe(409);
    expect(mockWriteScopeFields).not.toHaveBeenCalled();
  });

  it("returns 400 for set_bike_interest with an invalid bikeTypePreference", async () => {
    mockAdminAuth();
    const res = await PATCH(
      makeRequest("PATCH", { action: "set_bike_interest", wantsBikeRental: true, bikeTypePreference: "moped" }),
      { params: promiseParams },
    );
    expect(res.status).toBe(400);
  });

  it("normalizes admin roles before writing (PORTAL-03)", async () => {
    mockSuperAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "admin", status: "active" });
    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["finance", "not-a-role", " operations "] }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    expect(setMock).toHaveBeenCalledWith({ adminRoles: ["finance", "operations"] });
  });

  it("updates admin roles", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID, role: "admin", status: "active" });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["finance", "membership"] }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adminRoles).toEqual(["finance", "membership"]);
  });
});

// =============================================================================
// DELETE /api/admin/members/:id
// =============================================================================

describe("DELETE /api/admin/members/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteOrgProfile.mockReset().mockResolvedValue(undefined);
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(401);
  });

  it("returns 404 if member not found", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("prevents self-deletion", async () => {
    mockAdminAuth(MEMBER_ID); // admin ID matches the target member ID
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(400);
  });

  it("deletes member successfully", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    // One locked transaction in portal-data, not three unlocked deletes here.
    expect(mockDeleteOrgProfile).toHaveBeenCalledWith(expect.anything(), "org-1", MEMBER_ID);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("answers 409 when a referral to the member lands mid-delete", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID });
    mockDeleteOrgProfile.mockRejectedValueOnce(new ConflictError("A member was referred by this profile"));

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(409);
  });

  it("returns 403 if not admin", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(403);
  });

  it("returns 500 when an Error is thrown", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockRejectedValue(new Error("DB connection lost"));

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection lost");
  });

  it("returns 500 with default message when non-Error is thrown", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockRejectedValue("string error");

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete member");
  });

  it("returns 401 with fallback message when user is null and error is also null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});
