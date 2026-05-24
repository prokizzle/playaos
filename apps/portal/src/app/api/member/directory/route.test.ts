import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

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

// We mock db.select to be a function that returns a chainable builder
// and resolves to the data we configure per call.
const mockSelectCall = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  db: {
    select: (...args: unknown[]) => mockSelectCall(...args),
  },
}));

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";

const currentYear = new Date().getFullYear();

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/member/directory");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url, { headers: { authorization: "Bearer test-jwt" } });
}

function mockAuth(userId = "u1") {
  (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    user: {
      id: userId,
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
    },
    error: null,
  });
}

/**
 * Build a fluent chain that eventually resolves to `data`.
 * Supports: .from().where().orderBy().limit().offset() and .from().where()
 */
function buildSelectChain(data: unknown): unknown {
  const chain: Record<string, unknown> = {};
  const _resolve = () => Promise.resolve(data);
  // Make the chain thenable at any point and chainable through all typical Drizzle methods
  for (const method of ["from", "where", "orderBy", "limit", "offset", "groupBy"]) {
    chain[method] = vi.fn(() => chain);
  }
  // biome-ignore lint/suspicious/noThenProperty: Drizzle query builder is thenable
  chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(data).then(resolve, reject);
  return chain;
}

describe("GET /api/member/directory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns members with attendance data", async () => {
    mockAuth("u1");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // profiles query
        return buildSelectChain([
          {
            id: "u1",
            name: "Alice Smith",
            profilePhotoPath: null,
            yearJoined: 2023,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        // count query
        return buildSelectChain([{ count: 1 }]);
      }
      // camp years query
      return buildSelectChain([{ userId: "u1", year: currentYear, attendanceResponse: "attending" }]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members).toHaveLength(1);
    expect(body.members[0].isAttendingThisYear).toBe(true);
  });

  it("filters to only attending members when filter=attending", async () => {
    mockAuth("u1");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // attending user IDs from camp years
        return buildSelectChain([{ userId: "u1" }]);
      }
      if (idx === 1) {
        // profiles
        return buildSelectChain([
          {
            id: "u1",
            name: "Alice Smith",
            profilePhotoPath: null,
            yearJoined: 2023,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 2) {
        // count
        return buildSelectChain([{ count: 1 }]);
      }
      // camp years for returned members
      return buildSelectChain([{ userId: "u1", year: currentYear, attendanceResponse: "attending" }]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].isAttendingThisYear).toBe(true);
  });

  it("marks non-attending members correctly", async () => {
    mockAuth("u2");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u2",
            name: "Bob Jones",
            profilePhotoPath: null,
            yearJoined: 2024,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      return buildSelectChain([{ userId: "u2", year: currentYear, attendanceResponse: "not_attending" }]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].isAttendingThisYear).toBe(false);
  });

  it("returns 401 when not authenticated", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: null,
      error: "Unauthorized",
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
  });

  it("abbreviates non-admin member names", async () => {
    mockAuth("u3");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u3",
            name: "Charlie Brown",
            profilePhotoPath: null,
            yearJoined: 2023,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Charlie B.");
  });

  it("shows full name for admin members", async () => {
    mockAuth("u4");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u4",
            name: "Diana Prince",
            profilePhotoPath: null,
            yearJoined: 2022,
            role: "admin",
            bio: null,
            adminTitle: "Lead",
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Diana Prince");
  });

  it("filters by search query when q param is provided", async () => {
    mockAuth("u5");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u5",
            name: "Eve Adams",
            profilePhotoPath: null,
            yearJoined: 2023,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ q: "Eve" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].name).toBe("Eve A.");
  });

  it("handles filter=attending with no attending members (empty attendingUserIds)", async () => {
    mockAuth("u6");

    // When filter=attending, the route first queries memberCampYears for attending user IDs,
    // then uses inArray to filter profiles. With an empty attendee list, the route should
    // short-circuit and return an empty member list.
    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // attending user IDs query — no one is attending
        return buildSelectChain([]);
      }
      if (idx === 1) {
        // profiles query — empty since no attending users
        return buildSelectChain([]);
      }
      if (idx === 2) {
        // count query
        return buildSelectChain([{ count: 0 }]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest({ filter: "attending" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.limit).toBeDefined();
    expect(body.offset).toBeDefined();
  });

  it("handles empty count result gracefully (total defaults to 0)", async () => {
    mockAuth("u11");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([]);
      }
      if (idx === 1) {
        // empty count result
        return buildSelectChain([]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.total).toBe(0);
  });

  it("returns 500 when database throws an error", async () => {
    mockAuth("u7");

    mockSelectCall.mockImplementation(() => {
      throw new Error("DB connection failed");
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch directory");
  });

  it("returns 401 with fallback message when user is null and error is null", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: null,
      error: null,
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("uses Unknown for member with empty name", async () => {
    mockAuth("u9");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u9",
            name: "",
            profilePhotoPath: null,
            yearJoined: 2023,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].name).toBe("Unknown");
  });

  it("abbreviates single-word member name without a last initial", async () => {
    mockAuth("u10");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u10",
            name: "Cher",
            profilePhotoPath: null,
            yearJoined: 2023,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      return buildSelectChain([]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].name).toBe("Cher");
  });

  it("sorts yearsAttended ascending when member has multiple camp years", async () => {
    mockAuth("u8");

    let callIndex = 0;
    mockSelectCall.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return buildSelectChain([
          {
            id: "u8",
            name: "Frank Zappa",
            profilePhotoPath: null,
            yearJoined: 2020,
            role: "member",
            bio: null,
            adminTitle: null,
            is747Alumni: false,
          },
        ]);
      }
      if (idx === 1) {
        return buildSelectChain([{ count: 1 }]);
      }
      // Multiple camp year entries out of order
      return buildSelectChain([
        { userId: "u8", year: 2023, attendanceResponse: "attending" },
        { userId: "u8", year: 2021, attendanceResponse: "attending" },
        { userId: "u8", year: 2022, attendanceResponse: "attending" },
      ]);
    });

    const { GET } = await import("./route");
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].yearsAttended).toEqual([2021, 2022, 2023]);
  });
});
