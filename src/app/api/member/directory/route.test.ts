import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockFrom = vi.fn();

vi.mock("@/lib/supabase/env", () => ({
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
}));

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/member/directory");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url, { headers: { authorization: "Bearer test-jwt" } });
}

function chainableMock(data: unknown, count?: number) {
  const terminal = { data, count, error: null };
  // All methods return the chain. The chain is also thenable so it can be awaited at any point.
  // biome-ignore lint/suspicious/noThenProperty: Supabase query builder returns thenables
  const chain: Record<string, unknown> = {
    then: (r: (v: typeof terminal) => void) => Promise.resolve(terminal).then(r),
  };
  chain.select = vi.fn().mockReturnValue(chain);
  chain.in = vi.fn().mockReturnValue(chain);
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

  it("returns members with attendance data", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u1",
          name: "Alice Smith",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          admin_title: null,
          is_747_alumni: false,
        },
      ],
      1,
    );
    const campYearChain = chainableMock([
      { user_id: "u1", year: new Date().getFullYear(), attendance_response: "attending" },
    ]);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return campYearChain;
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

    const campYearFilterChain = chainableMock([{ user_id: "u1" }]);
    const profileChain = chainableMock(
      [
        {
          id: "u1",
          name: "Alice Smith",
          profile_photo_path: null,
          year_joined: 2023,
          role: "member",
          bio: null,
          admin_title: null,
          is_747_alumni: false,
        },
      ],
      1,
    );
    const campYearDataChain = chainableMock([{ user_id: "u1", year: currentYear, attendance_response: "attending" }]);

    let fromCallCount = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        fromCallCount++;
        if (fromCallCount === 1) return campYearFilterChain;
        return campYearDataChain;
      }
      return profileChain;
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].isAttendingThisYear).toBe(true);

    expect(campYearFilterChain.eq).toHaveBeenCalledWith("year", currentYear);
    expect(campYearFilterChain.eq).toHaveBeenCalledWith("attendance_response", "attending");
  });

  it("marks non-attending members correctly", async () => {
    const profileChain = chainableMock(
      [
        {
          id: "u2",
          name: "Bob Jones",
          profile_photo_path: null,
          year_joined: 2024,
          role: "member",
          bio: null,
          admin_title: null,
          is_747_alumni: false,
        },
      ],
      1,
    );
    const campYearChain = chainableMock([
      { user_id: "u2", year: new Date().getFullYear(), attendance_response: "not_attending" },
    ]);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return campYearChain;
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].isAttendingThisYear).toBe(false);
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
          admin_title: null,
          is_747_alumni: false,
        },
      ],
      1,
    );
    const campYearChain = chainableMock([]);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return campYearChain;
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
          admin_title: "Lead",
          is_747_alumni: false,
        },
      ],
      1,
    );
    const campYearChain = chainableMock([]);

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      return campYearChain;
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Diana Prince");
  });
});
