import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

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

// We mock db.select to be a function that returns a chainable builder
// and resolves to the data we configure per call.
const mockSelectCall = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: (...args: unknown[]) => mockSelectCall(...args),
  },
}));

import { getAuthenticatedUser } from "@/lib/api/auth";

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
});
