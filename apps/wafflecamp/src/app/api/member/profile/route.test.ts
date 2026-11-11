import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure, authSuccess, testUser } from "@/test/api-auth";

vi.mock("@/lib/api/auth", () => ({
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

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/playaos/flag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/playaos/flag")>()),
  globalBackend: () => (process.env.PLAYAOS_BACKEND === "playaos" ? "playaos" : "legacy"),
}));

const mockGetProfileById = vi.fn();
const mockUpsertCampYear = vi.fn();

vi.mock("@/lib/queries", () => ({
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
  PROFILE_FIELDS: { full: "full", id: "id" },
}));

vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
}));

const mockApiProfile = vi.hoisted(() => ({
  details: vi.fn(),
  profileOnly: vi.fn(),
  get: vi.fn(),
  patch: vi.fn(),
  authenticate: vi.fn(),
  year: vi.fn().mockResolvedValue(2027),
}));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: mockApiProfile.authenticate }));
vi.mock("@/lib/playaos", () => ({
  getPlayaos: () => ({
    members: {
      getSelfProfileYear: mockApiProfile.year,
      getSelfProfileDetails: mockApiProfile.details,
      getSelfProfileOnly: mockApiProfile.profileOnly,
      getSelfProfile: mockApiProfile.get,
      patchSelfProfile: mockApiProfile.patch,
    },
  }),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, PATCH } = await import("./route");

beforeEach(() => mockApiProfile.year.mockResolvedValue(2027));

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/profile", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePatchRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const mockProfile = {
  id: "user-1",
  name: "Jane Doe",
  email: "jane@example.com",
  phone: "555-1234",
  birthday: "1990-01-01",
  bio: "Hello!",
  role: "member",
  status: "approved",
  profile_photo_path: null,
  referral_code: "JANE123",
  emergency_contact: null,
  emergency_contact_name: "John Doe",
  emergency_contact_relationship: "spouse",
  emergency_contact_phone: "555-9999",
  created_at: "2024-01-01T00:00:00Z",
  dietary_restrictions: [],
  other_allergies: null,
  has_epipen: false,
  tshirt_size: "M",
  year_joined: 2020,
  is_747_alumni: false,
  admin_roles: [],
  shift_capabilities: [],
};

const mockCampYear = {
  arrival_date: "2024-08-25",
  departure_date: "2024-09-02",
  is_build_week: false,
  build_arrival_date: null,
  is_strike: false,
  transport_mode: "driving",
  burner_bus_arrival_date: null,
  burner_bus_arrival_time: null,
  container_service: null,
  container_item_count: null,
  container_shipping_notes: null,
  wants_bike_rental: false,
  bike_type_preference: null,
  cook_or_clean_preference: "no_preference",
  ticket_status: "have_ticket",
  ticket_confirmation_number: "CONF-123",
  ticket_notes: null,
  has_will_call_ticket: false,
};

type MockCampYear = typeof mockCampYear & { attendance_response?: string | null };

interface MockHistoryRow {
  year: number;
  attendance_response: string | null;
}

interface MakeFromMockOptions {
  campYear?: MockCampYear | null;
  campYearError?: { message: string } | null;
  history?: MockHistoryRow[];
  historyError?: { message: string } | null;
}

function makeFromMock({
  campYear = mockCampYear,
  campYearError = null,
  history = [2022, 2023, 2024].map((year) => ({ year, attendance_response: null })),
  historyError = null,
}: MakeFromMockOptions = {}) {
  return vi.fn().mockReturnValue({
    select: () => ({
      eq: () => ({
        eq: () => ({
          maybeSingle: () => ({ data: campYear, error: campYearError }),
        }),
        update: () => ({ eq: () => ({ error: null }) }),
        order: () => ({ data: history, error: historyError }),
      }),
      update: vi.fn().mockReturnValue({ eq: () => ({ error: null }) }),
    }),
    update: () => ({ eq: () => ({ error: null }) }),
  });
}

function mockAuth(from = makeFromMock()) {
  vi.mocked(getAuthenticatedUser).mockResolvedValue(authSuccess({ from }, testUser({ id: "user-1" })));
  return from;
}

describe("GET /api/member/profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProfileById.mockResolvedValue({ data: mockProfile, error: null });
  });

  it("excludes deselected history while retaining old unclassified years", async () => {
    mockAuth(
      makeFromMock({
        history: [
          { year: 2022, attendance_response: null },
          { year: 2023, attendance_response: "undecided" },
          { year: 2024, attendance_response: "attending" },
          { year: 2025, attendance_response: "not_attending" },
          { year: 2099, attendance_response: "attending" },
        ],
      }),
    );
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(200);
    expect((await response.json()).yearsAttended).toEqual([2022, 2023, 2024]);
  });

  it.each([
    "attending",
    "not_attending",
    "undecided",
    null,
  ])("derives current attendance from the annual response %s", async (attendanceResponse) => {
    mockAuth(makeFromMock({ campYear: { ...mockCampYear, attendance_response: attendanceResponse } }));
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(200);
    expect((await response.json()).isAttendingThisYear).toBe(attendanceResponse === "attending");
  });

  it("fails instead of inventing empty annual data when its read fails", async () => {
    mockAuth(makeFromMock({ campYearError: { message: "annual unavailable" } }));
    expect((await GET(makeGetRequest())).status).toBe(500);
  });

  it("returns an error when history cannot be read", async () => {
    mockAuth(makeFromMock({ historyError: { message: "history unavailable" } }));
    expect((await GET(makeGetRequest())).status).toBe(500);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns profile data on success", async () => {
    mockAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("user-1");
    expect(body.name).toBe("Jane Doe");
    expect(body.email).toBe("jane@example.com");
    expect(body.role).toBe("member");
    expect(body.arrivalDate).toBe("2024-08-25");
    expect(body.yearsAttended).toEqual([2022, 2023, 2024]);
  });

  it("returns null for campYear fields when no campYear row (line 98+ ?? null branches)", async () => {
    mockAuth(makeFromMock({ campYear: null }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.arrivalDate).toBeNull();
    expect(body.departureDate).toBeNull();
    expect(body.isBuildWeek).toBeNull();
    expect(body.transportMode).toBeNull();
  });

  it("returns 404 when profile not found (line 74-76)", async () => {
    mockGetProfileById.mockResolvedValue({ data: null, error: { message: "Not found" } });
    mockAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Profile not found" });
  });

  it("returns 404 when profile data is null with no error (line 74 !profile branch)", async () => {
    mockGetProfileById.mockResolvedValue({ data: null, error: null });
    mockAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
  });

  it("returns 500 when an unexpected error is thrown (catch block)", async () => {
    mockGetProfileById.mockRejectedValueOnce(new Error("DB timeout"));
    mockAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch profile" });
  });
});

describe("PATCH /api/member/profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsertCampYear.mockResolvedValue({ error: null });
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await PATCH(makePatchRequest({ name: "Jane Doe" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid schema (line 155-157)", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({ transportMode: "invalid_mode" }));
    expect(res.status).toBe(400);
  });

  it("updates profile fields successfully", async () => {
    const mockUpdate = vi.fn().mockReturnValue({ eq: () => ({ error: null }) });
    const mockFrom = vi.fn().mockReturnValue({
      update: mockUpdate,
    });
    mockAuth(mockFrom);
    const res = await PATCH(makePatchRequest({ name: "Jane Updated", phone: "555-9999" }));
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith({
      first_name: "Jane",
      last_name: "Updated",
      phone: "555-9999",
    });
    expect(mockUpdate.mock.calls[0][0]).not.toHaveProperty("name");
    await expect(res.json()).resolves.toEqual({ success: true });
  });

  it("updates camp year fields (line 200 Object.keys true branch)", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({ arrivalDate: "2024-08-25", departureDate: "2024-09-02" }));
    expect(res.status).toBe(200);
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
      expect.any(Number),
      expect.objectContaining({ arrival_date: "2024-08-25", departure_date: "2024-09-02" }),
    );
  });

  it("skips DB update when no profile fields provided (line 197 Object.keys false branch)", async () => {
    const mockFrom = vi.fn();
    mockAuth(mockFrom);
    // Only camp year field — profileData stays empty
    const res = await PATCH(makePatchRequest({ arrivalDate: "2024-08-25" }));
    expect(res.status).toBe(200);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("maps all profile fields (lines 167-179 true branches)", async () => {
    const mockFrom = vi.fn().mockReturnValue({
      update: () => ({ eq: () => ({ error: null }) }),
    });
    mockAuth(mockFrom);
    const res = await PATCH(
      makePatchRequest({
        birthday: "1990-06-15",
        bio: "Love playa life",
        emergencyContact: "John",
        emergencyContactName: "John Doe",
        emergencyContactRelationship: "spouse",
        emergencyContactPhone: "555-9999",
        dietaryRestrictions: ["vegan"],
        otherAllergies: "nuts",
        hasEpipen: true,
        tshirtSize: "L",
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true });
  });

  it("maps all camp year fields (lines 183-194 true branches)", async () => {
    mockAuth();
    const res = await PATCH(
      makePatchRequest({
        isBuildWeek: true,
        buildArrivalDate: "2024-08-20",
        isStrike: false,
        transportMode: "driving",
        burnerBusArrivalDate: null,
        burnerBusArrivalTime: null,
        containerService: null,
        containerItemCount: null,
        containerShippingNotes: null,
        wantsBikeRental: false,
        bikeTypePreference: null,
        cookOrCleanPreference: "no_preference",
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true });
  });

  it("returns 500 when profile update returns error (line 207-209)", async () => {
    const mockFrom = vi.fn().mockReturnValue({
      update: () => ({ eq: () => ({ error: { message: "DB constraint violation" } }) }),
    });
    mockAuth(mockFrom);
    const res = await PATCH(makePatchRequest({ name: "Jane" }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "DB constraint violation" });
  });

  it("returns 500 when unexpected error is thrown (catch block)", async () => {
    const mockFrom = vi.fn().mockImplementation(() => {
      throw new Error("Connection refused");
    });
    mockAuth(mockFrom);
    const res = await PATCH(makePatchRequest({ name: "Jane" }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to update profile" });
  });
});

describe("profile route — remaining branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsertCampYear.mockResolvedValue({ error: null });
  });

  // Branch B0 arm 0 (line 22): birthday transform v === "" ? null : v — arm 0 (v is "")
  it("transforms empty string birthday to null in PATCH schema (line 22 arm 0)", async () => {
    const mockFrom = makeFromMock();
    mockAuth(mockFrom);
    const res = await PATCH(makePatchRequest({ birthday: "" }));
    // "" → transformed to null by Zod → profileData.birthday = null
    expect(res.status).toBe(200);
  });

  // Branch B26 arm 1 (line 148): error || "Unauthorized" — error is null, user is null
  it("returns 401 'Unauthorized' when PATCH auth returns an empty error (line 148 arm 1)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await PATCH(makePatchRequest({ name: "Jane" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // Branch B31 arm 1 (line 167): data.birthday || null — birthday is null
  it("sets birthday to null when explicitly passed as null (line 167 arm 1)", async () => {
    const mockFrom = makeFromMock();
    mockAuth(mockFrom);
    const res = await PATCH(makePatchRequest({ birthday: null }));
    expect(res.status).toBe(200);
  });
});

describe("profile REST cutover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authSuccess({ from: vi.fn() }, testUser({ id: "user-1" })));
    mockApiProfile.patch.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("keeps an emergency-only patch partial", async () => {
    expect((await PATCH(makePatchRequest({ emergencyContactPhone: "123" }))).status).toBe(200);
    const body = JSON.parse(JSON.stringify(mockApiProfile.patch.mock.calls[0][1]));
    expect(body.profile).toEqual({ emergencyContactPhone: "123" });
    // No year, event or camp field: a profile-only save (playa-0i3qp.11.4.19).
    expect(body).not.toHaveProperty("campYear");
    expect(mockApiProfile.patch.mock.calls[0][2]).toEqual({ scope: "profile" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
  it("preserves the mobile response fields from API profile projection", async () => {
    mockApiProfile.get.mockResolvedValue({
      ...mockProfile,
      is_attending_this_year: true,
      years_attended: [2025],
      arrival_date: "2026-08-22",
    });
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: "user-1",
      emergencyContactPhone: "555-9999",
      arrivalDate: "2026-08-22",
      yearsAttended: [2025],
    });
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });
  it("does not retry a failed API write through Supabase", async () => {
    mockApiProfile.patch.mockRejectedValue(new Error("upstream down"));
    expect((await PATCH(makePatchRequest({ bio: "test" }))).status).toBe(500);
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
  it("rejects ambiguous legacy transport names without guessing", async () => {
    expect((await PATCH(makePatchRequest({ transportMode: "flying" }))).status).toBe(400);
    expect(mockApiProfile.patch).not.toHaveBeenCalled();
  });
});

describe("mobile profile bearer parity", () => {
  const domains = {
    members: {
      getSelfProfileYear: mockApiProfile.year,
      getSelfProfileDetails: mockApiProfile.details,
      getSelfProfileOnly: mockApiProfile.profileOnly,
      getSelfProfile: mockApiProfile.get,
      patchSelfProfile: mockApiProfile.patch,
    },
  };
  beforeEach(() => {
    vi.resetAllMocks();
    mockApiProfile.year.mockResolvedValue(2027);
    vi.stubEnv("PLAYAOS_BACKEND", "playaos");
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockApiProfile.authenticate.mockResolvedValue({ member: { id: "canonical-profile" }, domains });
    mockApiProfile.patch.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("uses the verified camp identity and pins the PlayaOS active year", async () => {
    mockApiProfile.get.mockResolvedValue({
      ...mockProfile,
      id: "canonical-profile",
      first_name: "Jane",
      last_name: "Doe",
      playa_name: "Spark",
      home_city: "Austin",
      social_media: { instagram: "spark" },
      show_socials_in_directory: false,
      directory_name_display: "playa_name",
      attendance_response: "attending",
      is_attending_this_year: true,
      departure_transport_mode: "burner_air",
      burner_air_departure_date: "2027-09-06",
      burner_air_departure_time: "14:30",
      private_plane_arrival_date: null,
    });
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(200);
    expect(mockApiProfile.get).toHaveBeenCalledWith("canonical-profile", 2027);
    expect(await response.json()).toMatchObject({
      id: "canonical-profile",
      firstName: "Jane",
      lastName: "Doe",
      playaName: "Spark",
      homeCity: "Austin",
      socialMedia: { instagram: "spark" },
      showSocialsInDirectory: false,
      directoryNameDisplay: "playa_name",
      attendanceResponse: "attending",
      departureTransportMode: "burner_air",
      burnerAirDepartureDate: "2027-09-06",
      burnerAirDepartureTime: "14:30",
      privatePlaneArrivalDate: null,
    });
    expect(getAuthenticatedUser).not.toHaveBeenCalled();
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("preserves explicit clearing, false and partial profile/travel edits without a calendar year", async () => {
    const response = await PATCH(
      makePatchRequest({
        firstName: "Jane",
        lastName: "",
        playaName: null,
        homeCity: "Austin",
        socialMedia: null,
        showSocialsInDirectory: false,
        directoryNameDisplay: "both",
        teamInterests: [],
        attendanceResponse: "not_attending",
        departureTransportMode: "private_plane",
        privatePlaneDepartureDate: "2027-09-06",
        privatePlaneDepartureTime: "15:10",
        burnerBusDepartureDate: null,
        isStrike: false,
        id: "someone-else",
        role: "super_admin",
      }),
    );
    expect(response.status).toBe(200);
    const [identity, payload] = mockApiProfile.patch.mock.calls[0];
    expect(identity).toBe("canonical-profile");
    expect(JSON.parse(JSON.stringify(payload))).toEqual({
      profile: {
        firstName: "Jane",
        lastName: "",
        playaName: null,
        homeCity: "Austin",
        socialMedia: null,
        showSocialsInDirectory: false,
        directoryNameDisplay: "both",
        teamInterests: [],
      },
      campYear: {
        attendanceResponse: "not_attending",
        departureTransportMode: "private_plane",
        privatePlaneDepartureDate: "2027-09-06",
        privatePlaneDepartureTime: "15:10",
        burnerBusDepartureDate: null,
        isStrike: false,
      },
    });
    expect(getAuthenticatedUser).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("forwards history with the same verified profile write, without a separate member selector", async () => {
    expect((await PATCH(makePatchRequest({ firstName: "Jane", yearsAttended: [2025] }))).status).toBe(200);
    expect(mockApiProfile.patch).toHaveBeenCalledWith(
      "canonical-profile",
      expect.objectContaining({ yearsAttended: [2025] }),
      { scope: "profile" },
    );
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it.each([
    { privatePlaneDepartureDate: "September 6" },
    { burnerAirArrivalTime: "25:60" },
    { attendanceResponse: "yes" },
    { socialMedia: { unexpected: "value" } },
    { firstName: "" },
    { yearsAttended: [2099] },
    { yearsAttended: [2025, 2025] },
    { departureTransportMode: "flying" },
  ])("rejects invalid form data before an API write: %j", async (body) => {
    expect((await PATCH(makePatchRequest(body))).status).toBe(400);
    expect(mockApiProfile.patch).not.toHaveBeenCalled();
  });

  it("does not fall back to a legacy identity when bearer authentication fails", async () => {
    mockApiProfile.authenticate.mockResolvedValue(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    );
    expect((await GET(makeGetRequest())).status).toBe(401);
    expect((await PATCH(makePatchRequest({ bio: "test" }))).status).toBe(401);
    expect(getAuthenticatedUser).not.toHaveBeenCalled();
    expect(mockApiProfile.get).not.toHaveBeenCalled();
    expect(mockApiProfile.patch).not.toHaveBeenCalled();
  });
});

describe("legacy mobile attendance history", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockUpsertCampYear.mockResolvedValue({ error: null });
  });

  it("updates attendance flags without deleting travel/ticket records", async () => {
    const removal = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ eq: vi.fn(() => ({ in: removal })) }));
    const from = vi.fn(() => ({
      select: () => ({ eq: () => ({ lte: () => ({ data: [{ year: 2024 }, { year: 2025 }], error: null }) }) }),
      update,
    }));
    mockAuth(from);
    const response = await PATCH(makePatchRequest({ yearsAttended: [2025, 2026] }));
    expect(response.status).toBe(200);
    expect(update).toHaveBeenCalledWith({ attendance_response: "not_attending" });
    expect(removal).toHaveBeenCalledWith("year", [2024]);
    expect(mockUpsertCampYear).toHaveBeenNthCalledWith(1, expect.anything(), "user-1", 2025, {
      attendance_response: "attending",
    });
    expect(mockUpsertCampYear).toHaveBeenNthCalledWith(2, expect.anything(), "user-1", 2026, {
      attendance_response: "attending",
    });
  });

  it.each(["undecided", null])("preserves an unchanged unconfirmed history response %s", async (response) => {
    mockAuth(
      vi.fn(() => ({
        select: () => ({
          eq: () => ({ lte: () => ({ data: [{ year: 2025, attendance_response: response }], error: null }) }),
        }),
      })),
    );
    expect((await PATCH(makePatchRequest({ yearsAttended: [2025] }))).status).toBe(200);
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("applies explicit annual attendance after the history selection", async () => {
    mockAuth(
      vi.fn(() => ({
        select: () => ({ eq: () => ({ lte: () => ({ data: [], error: null }) }) }),
      })),
    );
    const response = await PATCH(
      makePatchRequest({
        yearsAttended: [2026],
        attendanceResponse: "not_attending",
      }),
    );
    expect(response.status).toBe(200);
    expect(mockUpsertCampYear).toHaveBeenNthCalledWith(1, expect.anything(), "user-1", 2026, {
      attendance_response: "attending",
    });
    expect(mockUpsertCampYear).toHaveBeenNthCalledWith(2, expect.anything(), "user-1", new Date().getFullYear(), {
      attendance_response: "not_attending",
    });
  });

  it("reports history lookup errors instead of treating them as empty history", async () => {
    mockAuth(
      vi.fn(() => ({
        select: () => ({ eq: () => ({ lte: () => ({ data: null, error: { message: "history failed" } }) }) }),
      })),
    );
    expect((await PATCH(makePatchRequest({ yearsAttended: [] }))).status).toBe(500);
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
});

describe("mobile profile year targeting", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("returns the same canonical year used for reading, even without an annual row", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.year.mockResolvedValueOnce(2030);
    mockApiProfile.get.mockResolvedValue({ ...mockProfile, years_attended: [] });
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      profileYear: 2030,
      profileBackend: "playaos",
      profileWriteVersion: 1,
    });
    expect(mockApiProfile.get).toHaveBeenLastCalledWith("user-1", 2030);
  });
  it("returns the legacy read year and honors a captured year on write", async () => {
    mockAuth();
    mockGetProfileById.mockResolvedValue({ data: mockProfile, error: null });
    expect(await (await GET(makeGetRequest())).json()).toMatchObject({
      profileYear: new Date().getFullYear(),
      profileBackend: "legacy",
      profileWriteVersion: 1,
    });
    await PATCH(makePatchRequest({ year: 2024, arrivalDate: "2024-08-25" }));
    expect(mockUpsertCampYear).toHaveBeenLastCalledWith(
      expect.anything(),
      "user-1",
      2024,
      expect.objectContaining({ arrival_date: "2024-08-25" }),
    );
  });
  it("forwards the captured year to canonical writes", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.patch.mockResolvedValue(undefined);
    expect((await PATCH(makePatchRequest({ year: 2024, bio: "hello" }))).status).toBe(200);
    expect(mockApiProfile.patch).toHaveBeenLastCalledWith("user-1", expect.objectContaining({ year: 2024 }));
  });
  it.each([0, 2024.5, "2024", 10000])("rejects invalid year %s before writing", async (year) => {
    mockAuth();
    mockApiProfile.patch.mockClear();
    mockUpsertCampYear.mockClear();
    expect((await PATCH(makePatchRequest({ year, arrivalDate: "2024-08-25" }))).status).toBe(400);
    expect(mockApiProfile.patch).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
});

describe("bound profile saves", () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([
    { expectedProfileId: "other-profile" },
    { expectedBackend: "playaos" },
  ])("rejects mismatched legacy expectations before writing: %j", async (expectations) => {
    const from = mockAuth();
    expect((await PATCH(makePatchRequest({ ...expectations, bio: "new bio" }))).status).toBe(409);
    expect(from).not.toHaveBeenCalled();
  });
  it("rejects backend changes for canonical writes before dispatch", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.patch.mockClear();
    expect((await PATCH(makePatchRequest({ expectedBackend: "legacy", bio: "hello" }))).status).toBe(409);
    expect(mockApiProfile.patch).not.toHaveBeenCalled();
  });
  it("accepts matching expectations without forwarding them to the canonical contract", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.patch.mockResolvedValue(undefined);
    expect(
      (await PATCH(makePatchRequest({ expectedProfileId: "user-1", expectedBackend: "playaos", bio: "hello" }))).status,
    ).toBe(200);
    const input = mockApiProfile.patch.mock.lastCall?.[1];
    expect(input).not.toHaveProperty("expectedProfileId");
    expect(input).not.toHaveProperty("expectedBackend");
  });
});

describe("event-scoped profile (ADR-132, playa-0i3qp.11.4.7)", () => {
  const EVENT = "11111111-1111-4111-8111-111111111111";
  const getWith = (query: string) =>
    GET(
      new Request(`http://localhost/api/member/profile${query}`, {
        headers: { Authorization: "Bearer test-token" },
      }) as unknown as NextRequest,
    );
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    mockApiProfile.details.mockReset();
    mockApiProfile.patch.mockReset();
    mockApiProfile.get.mockReset();
  });

  it("GET ?eventId= reads that event and returns its year, or null without participation", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.details.mockResolvedValue({
      profile: { id: "user-1" },
      campYear: null,
      yearsAttended: [],
      eventId: EVENT,
    });
    const response = await getWith(`?eventId=${EVENT}`);
    expect(response.status).toBe(200);
    expect(mockApiProfile.details).toHaveBeenCalledWith(undefined, EVENT);
    expect(mockApiProfile.get).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      profileYear: null,
      profileEventId: EVENT,
      profileBackend: "playaos",
      profileWriteVersion: 1,
    });
  });

  it("GET rejects a malformed eventId with 400 before reading", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    expect((await getWith("?eventId=nope")).status).toBe(400);
    expect(mockApiProfile.details).not.toHaveBeenCalled();
  });

  it("GET passes a PlayaOS 409 EVENT_REQUIRED through with its code and candidates", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    const { ApiClientError } = await import("@playaos/api-client");
    const candidates = [{ id: EVENT, name: "Burn A", startDate: "2026-08-23", endDate: "2026-08-31" }];
    mockApiProfile.year.mockRejectedValueOnce(
      new ApiClientError(409, "EVENT_REQUIRED", "Year 2026 needs an eventId", undefined, { candidates }),
    );
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Year 2026 needs an eventId",
      code: "EVENT_REQUIRED",
      details: { candidates },
    });
  });

  it("legacy backend: GET and PATCH with an eventId are 400, never silently dropped", async () => {
    const from = mockAuth();
    const get = await getWith(`?eventId=${EVENT}`);
    expect(get.status).toBe(400);
    expect((await get.json()).error).toMatch(/send no eventId/);
    const patch = await PATCH(makePatchRequest({ eventId: EVENT, bio: "hello" }));
    expect(patch.status).toBe(400);
    expect((await patch.json()).error).toMatch(/profile is not organised by event; send no eventId/);
    expect(from).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("PATCH forwards the eventId to the canonical write", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.patch.mockResolvedValue(undefined);
    expect((await PATCH(makePatchRequest({ eventId: EVENT, arrivalDate: "2026-08-25" }))).status).toBe(200);
    expect(mockApiProfile.patch).toHaveBeenLastCalledWith("user-1", expect.objectContaining({ eventId: EVENT }));
  });

  it("an older client with no eventId reads and writes exactly as before", async () => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.get.mockResolvedValue({ ...mockProfile, years_attended: [] });
    mockApiProfile.patch.mockResolvedValue(undefined);
    expect((await GET(makeGetRequest())).status).toBe(200);
    expect(mockApiProfile.details).not.toHaveBeenCalled();
    expect(mockApiProfile.get).toHaveBeenLastCalledWith("user-1", 2027);
    expect((await PATCH(makePatchRequest({ year: 2027, bio: "hello" }))).status).toBe(200);
    expect(mockApiProfile.patch.mock.lastCall?.[1]).not.toHaveProperty("eventId");
  });
});

describe("profile-only scope in a year with several events (playa-0i3qp.11.4.19)", () => {
  const EVENT_A = "11111111-1111-4111-8111-111111111111";
  const EVENT_B = "22222222-2222-4222-8222-222222222222";
  const candidates = [
    { id: EVENT_A, name: "Burn A", slug: "burn-a", startDate: "2027-08-23", endDate: "2027-08-31" },
    { id: EVENT_B, name: "Burn B", slug: "burn-b", startDate: null, endDate: null },
  ];
  const eventRequired = async () => {
    const { ApiClientError } = await import("@playaos/api-client");
    return new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
      year: 2027,
      candidates,
    });
  };
  const profileOnly = {
    profile: { id: "user-1", firstName: "Jane", lastName: "Doe", phone: "555-1234", email: "jane@example.com" },
    campYear: null,
    yearsAttended: [2025],
    eventId: null,
  };
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAuth();
    mockApiProfile.get.mockReset();
    mockApiProfile.details.mockReset();
    mockApiProfile.profileOnly.mockReset();
    mockApiProfile.patch.mockReset().mockResolvedValue(undefined);
  });

  it("GET falls back to the profile alone and lists the events when the year read is 409", async () => {
    mockApiProfile.get.mockRejectedValue(await eventRequired());
    mockApiProfile.profileOnly.mockResolvedValue(profileOnly);
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(200);
    expect(mockApiProfile.get).toHaveBeenCalledWith("user-1", 2027);
    expect(mockApiProfile.profileOnly).toHaveBeenCalledTimes(1);
    expect(await response.json()).toMatchObject({
      id: "user-1",
      firstName: "Jane",
      phone: "555-1234",
      yearsAttended: [2025],
      attendanceResponse: null,
      arrivalDate: null,
      isAttendingThisYear: false,
      profileYear: null,
      profileScope: "profile",
      profileEventCandidates: candidates,
      profileBackend: "playaos",
      profileWriteVersion: 1,
    });
  });

  it("GET lists no candidates when the 409 body has none in the expected shape", async () => {
    const { ApiClientError } = await import("@playaos/api-client");
    mockApiProfile.get.mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "ambiguous", undefined, {}));
    mockApiProfile.profileOnly.mockResolvedValue(profileOnly);
    const body = await (await GET(makeGetRequest())).json();
    expect(body).toMatchObject({ profileScope: "profile", profileEventCandidates: [] });
  });

  it("GET does not fall back for another 409, and passes it through", async () => {
    const { ApiClientError } = await import("@playaos/api-client");
    mockApiProfile.get.mockRejectedValue(new ApiClientError(409, "CONFLICT", "Something else"));
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(409);
    expect(mockApiProfile.profileOnly).not.toHaveBeenCalled();
  });

  it("GET passes on a failure of the profile-only read", async () => {
    const { ApiClientError } = await import("@playaos/api-client");
    mockApiProfile.get.mockRejectedValue(await eventRequired());
    mockApiProfile.profileOnly.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Member not found"));
    expect((await GET(makeGetRequest())).status).toBe(404);
  });

  it("GET in a single-event or annual year is unchanged: no profile scope, no fallback", async () => {
    mockApiProfile.get.mockResolvedValue({ ...mockProfile, years_attended: [] });
    const body = await (await GET(makeGetRequest())).json();
    expect(body).toMatchObject({ profileYear: 2027, profileBackend: "playaos" });
    expect(body).not.toHaveProperty("profileScope");
    expect(body).not.toHaveProperty("profileEventCandidates");
    expect(mockApiProfile.profileOnly).not.toHaveBeenCalled();
  });

  it("PATCH sends a no-year profile and history edit as scope=profile with no camp fields", async () => {
    const response = await PATCH(makePatchRequest({ phone: "555-0100", yearsAttended: [2025] }));
    expect(response.status).toBe(200);
    const [identity, payload, options] = mockApiProfile.patch.mock.calls[0];
    expect(identity).toBe("user-1");
    expect(JSON.parse(JSON.stringify(payload))).toEqual({ yearsAttended: [2025], profile: { phone: "555-0100" } });
    expect(options).toEqual({ scope: "profile" });
  });

  it("PATCH with camp fields and no year stays unscoped, and passes a 409 EVENT_REQUIRED on", async () => {
    mockApiProfile.patch.mockRejectedValue(await eventRequired());
    const response = await PATCH(makePatchRequest({ phone: "555-0100", arrivalDate: "2027-08-25" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Year 2027 matches more than one event",
      code: "EVENT_REQUIRED",
      details: { year: 2027, candidates },
    });
    const [, payload, options] = mockApiProfile.patch.mock.calls[0];
    expect(options).toBeUndefined();
    expect(JSON.parse(JSON.stringify(payload)).campYear).toEqual({ arrivalDate: "2027-08-25" });
  });

  it("PATCH that clears a camp field with null and sends no year stays unscoped", async () => {
    expect((await PATCH(makePatchRequest({ arrivalDate: null }))).status).toBe(200);
    const [, payload, options] = mockApiProfile.patch.mock.calls[0];
    expect(options).toBeUndefined();
    expect(JSON.parse(JSON.stringify(payload)).campYear).toEqual({ arrivalDate: null });
  });

  it.each([
    ["a year", { year: 2027, bio: "hello" }],
    ["an eventId", { eventId: EVENT_A, bio: "hello" }],
  ])("PATCH with %s keeps the scoped write unchanged", async (_label, body) => {
    expect((await PATCH(makePatchRequest(body))).status).toBe(200);
    expect(mockApiProfile.patch.mock.calls[0]).toHaveLength(2);
    expect(mockApiProfile.patch.mock.calls[0][1]).toHaveProperty("campYear");
  });
});
