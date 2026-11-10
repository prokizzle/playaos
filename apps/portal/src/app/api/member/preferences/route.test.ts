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

const mockFindFirstProfile = vi.fn();
const mockUpdateChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, PATCH } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/preferences", {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePatchRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/preferences", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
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

function setupUpdateMock(): ReturnType<typeof vi.fn> {
  const capturedArgs: Record<string, unknown>[] = [];
  const whereMock = vi.fn().mockResolvedValue(undefined);
  const setMock = vi.fn((data: Record<string, unknown>) => {
    capturedArgs.push(data);
    return { where: whereMock };
  });
  mockUpdateChain.mockReturnValue({ set: setMock });
  return setMock;
}

describe("GET /api/member/preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns preferences for a regular member", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue({
      emailMarketingOptIn: true,
      adminNotificationPrefs: null,
      role: "member",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.emailMarketingOptIn).toBe(true);
    expect(body.adminNotifications).toBeUndefined();
  });

  it("includes admin notification prefs for admin users", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue({
      emailMarketingOptIn: false,
      adminNotificationPrefs: { applications: true, payments: false, shifts: true, logistics: true },
      role: "admin",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.emailMarketingOptIn).toBe(false);
    expect(body.adminNotifications).toEqual({
      applications: true,
      payments: false,
      shifts: true,
      logistics: true,
    });
  });

  it("includes admin notification prefs for super_admin users", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue({
      emailMarketingOptIn: true,
      adminNotificationPrefs: null,
      role: "super_admin",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    // When adminNotificationPrefs is null, defaults are used
    expect(body.adminNotifications).toEqual({
      applications: true,
      payments: true,
      shifts: true,
      logistics: true,
    });
  });

  it("returns emailMarketingOptIn as false when null", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue({
      emailMarketingOptIn: null,
      adminNotificationPrefs: null,
      role: "member",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.emailMarketingOptIn).toBe(false);
  });

  it("returns 404 when profile not found", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue(undefined);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("Profile not found");
  });

  it("returns 500 when database throws", async () => {
    mockAuth();
    mockFindFirstProfile.mockRejectedValue(new Error("DB connection failed"));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch preferences");
  });

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});

describe("PATCH /api/member/preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(401);
  });

  it("returns 400 if emailMarketingOptIn is missing", async () => {
    mockAuth();

    const res = await PATCH(makePatchRequest({}));
    expect(res.status).toBe(400);
  });

  it("updates communication preferences (opt in)", async () => {
    mockAuth();
    const setMock = setupUpdateMock();

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(200);

    const updateArg = setMock.mock.calls[0][0];
    expect(updateArg.emailMarketingOptIn).toBe(true);
    expect(updateArg.marketingOptInAt).toBeDefined();
    expect(updateArg.marketingOptOutAt).toBeUndefined();
  });

  it("updates communication preferences (opt out)", async () => {
    mockAuth();
    const setMock = setupUpdateMock();

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: false }));
    expect(res.status).toBe(200);

    const updateArg = setMock.mock.calls[0][0];
    expect(updateArg.emailMarketingOptIn).toBe(false);
    expect(updateArg.marketingOptOutAt).toBeDefined();
    expect(updateArg.marketingOptInAt).toBeUndefined();
  });

  it("updates admin notification prefs for admin users", async () => {
    mockAuth();

    // First call: role check (findFirst)
    mockFindFirstProfile.mockResolvedValue({ role: "admin" });
    const setMock = setupUpdateMock();

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: false, shifts: true, logistics: false },
      }),
    );
    expect(res.status).toBe(200);

    const updateArg = setMock.mock.calls[0][0];
    expect(updateArg.adminNotificationPrefs).toEqual({
      applications: true,
      payments: false,
      shifts: true,
      logistics: false,
    });
  });

  it("returns 403 when non-admin tries to set admin notifications", async () => {
    mockAuth();

    // Role check returns member
    mockFindFirstProfile.mockResolvedValue({ role: "member" });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 403 when profile not found for admin notifications", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue(undefined);

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid admin notification schema", async () => {
    mockAuth();
    mockFindFirstProfile.mockResolvedValue({ role: "admin" });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: "not-a-boolean" },
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 500 with error message when PATCH throws", async () => {
    mockAuth();
    setupUpdateMock();
    // Make request.json() work but dbAdmin.update throw
    const whereMock = vi.fn().mockRejectedValue(new Error("DB write failed"));
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB write failed");
  });

  it("returns 500 with default message when PATCH throws non-Error", async () => {
    mockAuth();
    const whereMock = vi.fn().mockRejectedValue("string-error");
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update preferences");
  });

  it("returns 401 with default message when PATCH error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});
