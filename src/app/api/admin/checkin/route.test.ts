import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockSelectFrom = vi.fn();
const mockQueryCheckinLogFindFirst = vi.fn();
const mockInsert = vi.fn();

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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: (...args: unknown[]) => mockSelectFrom(...args),
    query: {
      checkinLog: { findFirst: (...args: unknown[]) => mockQueryCheckinLogFindFirst(...args) },
    },
    insert: (...args: unknown[]) => mockInsert(...args),
  },
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST } = await import("./route");

function makeGetRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/checkin");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/checkin", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAdminAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "admin-1",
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

function mockMemberAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "member-1", role: "member", orgId: "org-1" } as any,
    error: null,
  });
}

// Helper to build a chainable select mock
function _makeSelectChain(result: unknown[]) {
  const limitMock = vi.fn().mockResolvedValue(result);
  const orderByMock = vi.fn().mockReturnValue({ limit: limitMock });
  // For queries without limit (active presence returns array directly from where)
  const whereMock = vi.fn().mockReturnValue({ orderBy: orderByMock, limit: limitMock });
  // Also make where resolve directly as we do in the active presence case
  whereMock.mockImplementation(() => {
    const chain = { orderBy: orderByMock, limit: limitMock };
    // Return resolved promise for direct await
    const promiseChain = Object.assign(Promise.resolve(result), chain);
    return promiseChain;
  });
  const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
  const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
  return fromMock;
}

// =============================================================================
// GET /api/admin/checkin
// =============================================================================

describe("GET /api/admin/checkin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    mockMemberAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns active presence list", async () => {
    mockAdminAuth();

    const presenceData = [
      {
        id: "checkin-1",
        userId: "user-1",
        type: "general",
        checkedInAt: "2026-02-08T10:00:00Z",
        notes: null,
        profileName: "Test User",
        profileEmail: "test@example.com",
      },
    ];

    // For active presence: select().from().leftJoin().where().orderBy()
    const orderByMock = vi.fn().mockResolvedValue(presenceData);
    const whereMock = vi.fn().mockReturnValue({ orderBy: orderByMock });
    const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
    const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.presence).toHaveLength(1);
    expect(body.presence[0].name).toBe("Test User");
    expect(body.presence[0].checkinId).toBe("checkin-1");
  });

  it("returns history when requested", async () => {
    mockAdminAuth();

    const historyData = [
      {
        id: "checkin-1",
        userId: "user-1",
        type: "general",
        checkedInAt: "2026-02-08T10:00:00Z",
        checkedOutAt: "2026-02-08T18:00:00Z",
        notes: "Gate duty",
        profileName: "Test User",
        profileEmail: "test@example.com",
      },
    ];

    // For history: select().from().leftJoin().where().orderBy().limit()
    const limitMock = vi.fn().mockResolvedValue(historyData);
    const orderByMock = vi.fn().mockReturnValue({ limit: limitMock });
    const whereMock = vi.fn().mockReturnValue({ orderBy: orderByMock });
    const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
    const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest({ history: "true" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.history).toHaveLength(1);
    expect(body.history[0].checkedOutAt).toBe("2026-02-08T18:00:00Z");
  });
});

// =============================================================================
// POST /api/admin/checkin
// =============================================================================

describe("POST /api/admin/checkin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makePostRequest({ userId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    mockMemberAuth();
    const res = await POST(makePostRequest({ userId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 409 if member already checked in", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue({ id: "existing-checkin" });

    const res = await POST(
      makePostRequest({
        userId: "00000000-0000-0000-0000-000000000001",
        type: "general",
      }),
    );
    expect(res.status).toBe(409);
  });

  it("checks in member successfully", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-checkin", checkedInAt: "2026-02-08T10:00:00Z" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        userId: "00000000-0000-0000-0000-000000000001",
        type: "placement",
        notes: "Early arrival",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.checkinId).toBe("new-checkin");
  });
});
