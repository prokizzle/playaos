import type { NextRequest } from "next/server";

import type { AuthenticatedUserResult } from "@playa-os/portal-infra/api/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Off-contract auth result: the route must still answer 401 if the helper ever returns neither a user nor an error. */
const NO_USER_NO_ERROR = { user: null, error: null } as unknown as AuthenticatedUserResult;

// --- Mocks ---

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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
}));

const mockFindMany = vi.fn();
const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      deviceTokens: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST, DELETE } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/devices", {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/devices", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function makeDeleteRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/devices", {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth(userId = "user-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: userId,
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

// =============================================================================
// GET /api/member/devices
// =============================================================================

describe("GET /api/member/devices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns registered devices", async () => {
    mockAuth();
    mockFindMany.mockResolvedValue([
      {
        id: "dev-1",
        token: "abc123",
        platform: "ios",
        environment: "production",
        isActive: true,
        createdAt: "2026-02-08T10:00:00Z",
        updatedAt: "2026-02-08T10:00:00Z",
      },
    ]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.devices).toHaveLength(1);
    expect(body.devices[0].token).toBe("abc123");
    expect(body.devices[0].platform).toBe("ios");
    expect(body.devices[0].isActive).toBe(true);
  });
});

// =============================================================================
// POST /api/member/devices
// =============================================================================

describe("POST /api/member/devices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await POST(makePostRequest({ token: "abc", platform: "ios" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing token", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ platform: "ios" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid platform", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ token: "abc", platform: "windows" }));
    expect(res.status).toBe(400);
  });

  it("registers device token", async () => {
    mockAuth();
    // dbAdmin.insert().values().onConflictDoUpdate().returning() => [{ id: "dev-new" }]
    const returningMock = vi.fn().mockResolvedValue([{ id: "dev-new" }]);
    const onConflictMock = vi.fn(() => ({ returning: returningMock }));
    const valuesMock = vi.fn(() => ({ onConflictDoUpdate: onConflictMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("dev-new");
    expect(body.registered).toBe(true);
  });

  it("registers android device with sandbox environment", async () => {
    mockAuth();
    const returningMock = vi.fn().mockResolvedValue([{ id: "dev-android" }]);
    const onConflictMock = vi.fn(() => ({ returning: returningMock }));
    const valuesMock = vi.fn(() => ({ onConflictDoUpdate: onConflictMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ token: "android-token", platform: "android", environment: "sandbox" }));
    expect(res.status).toBe(201);
  });

  it("returns 500 with error message when POST throws Error", async () => {
    mockAuth();
    const returningMock = vi.fn().mockRejectedValue(new Error("DB insert failed"));
    const onConflictMock = vi.fn(() => ({ returning: returningMock }));
    const valuesMock = vi.fn(() => ({ onConflictDoUpdate: onConflictMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB insert failed");
  });

  it("returns 500 with default message when POST throws non-Error", async () => {
    mockAuth();
    const returningMock = vi.fn().mockRejectedValue("string-error");
    const onConflictMock = vi.fn(() => ({ returning: returningMock }));
    const valuesMock = vi.fn(() => ({ onConflictDoUpdate: onConflictMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to register device");
  });

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await POST(makePostRequest({ token: "abc", platform: "ios" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});

// =============================================================================
// DELETE /api/member/devices
// =============================================================================

describe("DELETE /api/member/devices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await DELETE(makeDeleteRequest({ token: "abc" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing token", async () => {
    mockAuth();
    const res = await DELETE(makeDeleteRequest({}));
    expect(res.status).toBe(400);
  });

  it("unregisters device token", async () => {
    mockAuth();
    // dbAdmin.update().set().where() => Promise<void>
    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unregistered).toBe(true);
  });

  it("returns 500 with error message when DELETE throws Error", async () => {
    mockAuth();
    const whereMock = vi.fn().mockRejectedValue(new Error("DB delete failed"));
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB delete failed");
  });

  it("returns 500 with default message when DELETE throws non-Error", async () => {
    mockAuth();
    const whereMock = vi.fn().mockRejectedValue("string-error");
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to unregister device");
  });

  it("returns 401 with default message when DELETE error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await DELETE(makeDeleteRequest({ token: "abc" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});

// =============================================================================
// GET /api/member/devices - additional coverage
// =============================================================================

describe("GET /api/member/devices - error handling", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 500 when findMany throws", async () => {
    mockAuth();
    mockFindMany.mockRejectedValue(new Error("DB read failed"));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch devices");
  });

  it("returns 401 with default message when GET error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns empty devices array when no tokens exist", async () => {
    mockAuth();
    mockFindMany.mockResolvedValue([]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.devices).toEqual([]);
  });
});
