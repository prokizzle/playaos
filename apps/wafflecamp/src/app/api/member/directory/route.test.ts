import { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockListDirectory = vi.hoisted(() => vi.fn());
const mockListDirectoryPage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/playaos", () => ({
  getPlayaos: () => ({ members: { listDirectory: mockListDirectory, listDirectoryPage: mockListDirectoryPage } }),
}));
const mockGetUser = vi.fn();
const mockFrom = vi.fn();

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseProjectUrl: () => "https://test.supabase.co",
  getSupabaseUrl: () => "https://test.supabase.co",
  getSupabasePublishableKey: () => "test-anon-key",
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/member/directory");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url, { headers: { authorization: "Bearer test-jwt" } });
}

function chainableMock(data: unknown, count?: number) {
  const terminal = { data, count, error: null };
  // All methods return the chain. The chain is also thenable so it can be awaited at any point.
  const chain: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: Supabase query builder returns thenables; mock must match.
    then: (r: (v: typeof terminal) => void) => Promise.resolve(terminal).then(r),
  };
  chain.select = vi.fn().mockReturnValue(chain);
  chain.in = vi.fn().mockReturnValue(chain);
  chain.or = vi.fn().mockReturnValue(chain);
  chain.not = vi.fn().mockReturnValue(chain);
  chain.ilike = vi.fn().mockReturnValue(chain);
  chain.eq = vi.fn().mockReturnValue(chain);
  chain.order = vi.fn().mockReturnValue(chain);
  chain.range = vi.fn().mockResolvedValue(terminal);
  return chain;
}

describe("GET /api/member/directory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  });

  it.each<Record<string, string>>([
    { limit: "0" },
    { limit: "-1" },
    { limit: "1.5" },
    { limit: "2oops" },
    { limit: "" },
    { limit: "Infinity" },
    { offset: "-1" },
    { offset: "1.5" },
    { offset: "NaN" },
    { offset: "" },
    { offset: "9007199254740991" },
    { limit: "9007199254740992" },
  ])("rejects malformed pagination before querying either backend: %j", async (params) => {
    const { GET } = await import("./route");
    expect((await GET(makeRequest(params))).status).toBe(400);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockListDirectoryPage).not.toHaveBeenCalled();
  });

  it("caps a valid large page and orders duplicate names by id", async () => {
    const chain = chainableMock([], 0);
    mockFrom.mockReturnValue(chain);
    const { GET } = await import("./route");
    const response = await GET(makeRequest({ limit: "150", offset: "50" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ limit: 100, offset: 50 });
    expect(chain.range).toHaveBeenCalledWith(50, 149);
    expect(chain.order).toHaveBeenNthCalledWith(1, "name", { ascending: true });
    expect(chain.order).toHaveBeenNthCalledWith(2, "id", { ascending: true });
  });

  it("returns members with attendance data", async () => {
    const y = new Date().getFullYear();
    const profileChain = chainableMock(
      [
        {
          id: "u1",
          name: "Alice Smith",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [{ user_id: "u1", year: y, attendance_response: "attending" }],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members).toHaveLength(1);
    expect(body.members[0].isAttendingThisYear).toBe(true);
  });

  it("filters to only attending members when filter=attending", async () => {
    const currentYear = new Date().getFullYear();
    const profileChain = chainableMock(
      [
        {
          id: "u1",
          name: "Alice Smith",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [{ user_id: "u1", year: currentYear, attendance_response: "attending" }],
        },
      ],
      1,
    );
    const yearHistoryChain = chainableMock([
      { user_id: "u1", year: currentYear - 1, attendance_response: "attending" },
      { user_id: "u1", year: currentYear, attendance_response: "attending" },
    ]);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      if (table === "member_camp_years") return yearHistoryChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].isAttendingThisYear).toBe(true);
    expect(body.members[0].yearsAttended).toEqual([currentYear - 1, currentYear]);

    expect(profileChain.select).toHaveBeenCalledWith(
      expect.stringContaining("member_camp_years!inner("),
      expect.objectContaining({ count: "exact" }),
    );
    expect(profileChain.eq).toHaveBeenCalledWith("member_camp_years.year", currentYear);
    expect(profileChain.eq).toHaveBeenCalledWith("member_camp_years.attendance_response", "attending");
  });

  it("marks non-attending members correctly", async () => {
    const y = new Date().getFullYear();
    const profileChain = chainableMock(
      [
        {
          id: "u2",
          name: "Bob Jones",
          profile_photo_path: null,
          year_joined: 2024,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [{ user_id: "u2", year: y, attendance_response: "not_attending" }],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].isAttendingThisYear).toBe(false);
  });

  it("returns 500 when camp year history fetch fails (attendingFilter)", async () => {
    const currentYear = new Date().getFullYear();
    const profileChain = chainableMock(
      [
        {
          id: "u1",
          name: "Alice Smith",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [{ user_id: "u1", year: currentYear, attendance_response: "attending" }],
        },
      ],
      1,
    );

    // Year history query returns error
    const errorChain: Record<string, unknown> = {
      // biome-ignore lint/suspicious/noThenProperty: Supabase query builder returns thenables; mock must match.
      then: (r: (v: unknown) => void) =>
        Promise.resolve({ data: null, error: { message: "Year fetch error" } }).then(r),
    };
    errorChain.select = vi.fn().mockReturnValue(errorChain);
    errorChain.in = vi.fn().mockReturnValue(errorChain);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      if (table === "member_camp_years") return errorChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("camp year data");
  });

  it("returns 500 when main database query throws", async () => {
    const errorChain = chainableMock(null);
    (errorChain as Record<string, unknown>).range = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Connection lost" },
      count: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return errorChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to fetch directory");
  });

  it("returns 401 when not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: "bad token" });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
  });

  it("abbreviates non-admin member names", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u3",
          name: "Charlie Brown",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Charlie B.");
  });

  it("shows full name for admin members", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u4",
          name: "Diana Prince",
          profile_photo_path: null,
          year_joined: 2022,
          role: "admin",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Diana Prince");
  });

  it("applies city, exact ID and eligibility filters before pagination without exposing private fields", async () => {
    const id = "f4dbb9af-361a-419b-9401-93032c4cd668";
    const chain = chainableMock(
      [
        {
          id,
          name: "Alice Smith",
          playa_name: "Sparkle",
          home_city: "Oakland",
          role: "member",
          email: "private",
          phone: "private",
          profile_photo_path: "http://internal.test/photo.jpg",
          show_socials_in_directory: false,
          social_media: { instagram: "private" },
          member_camp_years: [],
        },
      ],
      1,
    );
    mockFrom.mockReturnValue(chain);
    const { GET } = await import("./route");
    const response = await GET(makeRequest({ id, homeCity: "New_%", q: "Sparkle,admin" }));
    expect(response.status).toBe(200);
    const row = (await response.json()).members[0];
    expect(row).toMatchObject({
      playaName: "Sparkle",
      homeCity: "Oakland",
      socialMedia: null,
      profilePhotoUrl: "https://test.supabase.co/photo.jpg",
    });
    expect(row).not.toHaveProperty("email");
    expect(row).not.toHaveProperty("phone");
    expect(chain.eq).toHaveBeenCalledWith("id", id);
    expect(chain.eq).toHaveBeenCalledWith("is_test_account", false);
    expect(chain.ilike).toHaveBeenCalledWith("home_city", "%New\\_\\%%");
    expect(chain.or).toHaveBeenCalledWith('name.ilike."%Sparkle,admin%",playa_name.ilike."%Sparkle,admin%"');
  });

  it("filters shelter and active-year shift membership with embeds before the profile range", async () => {
    const id = "f4dbb9af-361a-419b-9401-93032c4cd668";
    const profile = chainableMock([], 0);
    mockFrom.mockReturnValue(profile);
    const { GET } = await import("./route");
    expect((await GET(makeRequest({ shelterId: id, shiftTypeId: id }))).status).toBe(200);
    expect(profile.select).toHaveBeenCalledWith(
      expect.stringContaining("shelter_assignments!shelter_assignments_user_id_fkey!inner(shelter_id)"),
      { count: "exact" },
    );
    expect(profile.select).toHaveBeenCalledWith(
      expect.stringContaining(
        "shift_signups!shift_signups_user_id_fkey!inner(shifts!shift_signups_shift_id_fkey!inner(shift_type_id, year))",
      ),
      { count: "exact" },
    );
    expect(profile.eq).toHaveBeenCalledWith("shelter_assignments.shelter_id", id);
    expect(profile.eq).toHaveBeenCalledWith("shift_signups.shifts.shift_type_id", id);
    expect(profile.eq).toHaveBeenCalledWith("shift_signups.shifts.year", new Date().getFullYear());
    expect(mockFrom).not.toHaveBeenCalledWith("shelter_assignments");
    expect(mockFrom).not.toHaveBeenCalledWith("shift_signups");
  });

  it("supports not-attending including members without annual rows", async () => {
    const profile = chainableMock([], 0);
    const annual = chainableMock([{ user_id: "attending-id" }]);
    mockFrom.mockImplementation((table) => (table === "profiles" ? profile : annual));
    const { GET } = await import("./route");
    expect((await GET(makeRequest({ comingThisYear: "false" }))).status).toBe(200);
    expect(profile.not).toHaveBeenCalledWith("id", "in", "(attending-id)");
    expect(annual.eq).toHaveBeenCalledWith("attendance_response", "attending");
  });

  it("fails non-attending history lookup instead of silently including attending members", async () => {
    const profile = chainableMock([], 0);
    const annual = chainableMock([]);
    annual.range = vi.fn().mockResolvedValue({ data: null, error: new Error("offline") });
    mockFrom.mockImplementation((table) => (table === "profiles" ? profile : annual));
    const { GET } = await import("./route");
    expect((await GET(makeRequest({ comingThisYear: "false" }))).status).toBe(500);
    expect(profile.range).not.toHaveBeenCalled();
  });

  it("does not truncate non-attending exclusion at a thousand annual rows", async () => {
    const profile = chainableMock([], 0);
    const annual = chainableMock([]);
    annual.range = vi
      .fn()
      .mockResolvedValueOnce({ data: Array.from({ length: 1000 }, (_, i) => ({ user_id: `u${i}` })), error: null })
      .mockResolvedValueOnce({ data: [{ user_id: "last" }], error: null });
    mockFrom.mockImplementation((table) => (table === "profiles" ? profile : annual));
    const { GET } = await import("./route");
    expect((await GET(makeRequest({ comingThisYear: "false" }))).status).toBe(200);
    expect(annual.range).toHaveBeenNthCalledWith(2, 1000, 1999);
    expect(profile.not).toHaveBeenCalledWith("id", "in", expect.stringContaining("last"));
  });

  // --- Branch coverage: line 24 `error || !user` path when getUser returns null user ---
  it("returns 401 when supabase returns no user with no error (line 24 !user branch)", async () => {
    // directory uses real getAuthenticatedUser (mocked at supabase-js level);
    // when getUser returns { user: null, error: null }, auth returns "Invalid or expired token"
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Invalid or expired token");
  });

  // --- Branch coverage: line 51 `if (searchQuery)` true branch ---
  it("applies ilike filter when q param is provided (line 51 true branch)", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u5",
          name: "Eve Adams",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ q: "Eve" }));
    expect(res.status).toBe(200);
    expect(profileChain.or).toHaveBeenCalledWith('name.ilike."%Eve%",playa_name.ilike."%Eve%"');
  });

  // --- Branch coverage: line 69 `members.length > 0` false branch (attending filter, zero results) ---
  it("skips year history fetch when attending filter returns empty members (line 69 false branch)", async () => {
    const profileChain = chainableMock([], 0);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(0);
    expect(body.total).toBe(0);
    expect(mockFrom).not.toHaveBeenCalledWith("member_camp_years");
  });

  // --- Branch coverage: line 79 `yearRows || []` right side (null yearRows) ---
  it("treats yearRows as empty array when null (line 79 || branch)", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u6",
          name: "Frank Green",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [],
        },
      ],
      1,
    );
    // null yearRows
    const nullYearChain: Record<string, unknown> = {
      // biome-ignore lint/suspicious/noThenProperty: Supabase query builder returns thenables; mock must match.
      then: (r: (v: unknown) => void) => Promise.resolve({ data: null, error: null }).then(r),
    };
    nullYearChain.select = vi.fn().mockReturnValue(nullYearChain);
    nullYearChain.in = vi.fn().mockReturnValue(nullYearChain);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      if (table === "member_camp_years") return nullYearChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].yearsAttended).toEqual([]);
  });

  // --- Branch coverage: line 87 `members || []` right side + line 115 `count || 0` ---
  it("returns empty members array and zero total when data is null (lines 87 + 115 || branches)", async () => {
    const nullDataChain = chainableMock(null);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return nullDataChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toEqual([]);
    expect(body.total).toBe(0);
  });

  // --- Branch coverage: line 99 single-word name `parts.length <= 1` true branch ---
  it("returns single-word name as-is for members with one name part (line 99 true branch)", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u7",
          name: "Cher",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.members[0].name).toBe("Cher");
  });

  // --- Branch coverage: line 99 `parts[0] || "Unknown"` right side (empty name) ---
  it("returns 'Unknown' when member name is empty string (line 99 || branch)", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u8",
          name: "",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          is_747_alumni: false,
          member_camp_years: [],
        },
      ],
      1,
    );

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return chainableMock([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.members[0].name).toBe("Unknown");
  });
});

describe("directory REST cutover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("rejects invalid pagination without dispatching the canonical API or legacy storage", async () => {
    const { GET } = await import("./route");
    expect((await GET(makeRequest({ offset: "-1" }))).status).toBe(400);
    expect(mockListDirectoryPage).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
  it("requests one filtered page and maps it with name privacy and the filtered total", async () => {
    mockListDirectoryPage.mockResolvedValue({
      items: [
        {
          id: "member",
          role: "member",
          name: "Alice Smith",
          yearsAttended: [2025, 2023],
          isAttendingThisYear: true,
          bio: "Hello",
          yearJoined: 2023,
        },
        { id: "admin", role: "admin", name: "Alice Council", yearsAttended: [2026], isAttendingThisYear: true },
      ],
      total: 7,
    });
    const { GET } = await import("./route");
    const response = await GET(makeRequest({ q: "alice", limit: "2", offset: "4", filter: "attending" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      total: 7,
      limit: 2,
      offset: 4,
      members: [
        { id: "member", name: "Alice S.", yearsAttended: [2023, 2025], bio: "Hello", yearJoined: 2023 },
        { id: "admin", name: "Alice Council" },
      ],
    });
    expect(mockListDirectoryPage).toHaveBeenCalledTimes(1);
    expect(mockListDirectoryPage).toHaveBeenCalledWith(
      expect.objectContaining({ search: "alice", directoryMode: true, attending: true, limit: 2, offset: 4 }),
    );
    expect(mockListDirectory).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
  it("does not fall back to Supabase after an API failure", async () => {
    mockListDirectoryPage.mockRejectedValue(new Error("upstream failed"));
    const { GET } = await import("./route");
    expect((await GET(makeRequest())).status).toBe(500);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
