import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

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

const mockFindFirstProfile = vi.fn();
const mockUpdateChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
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
});

describe("PATCH /api/member/preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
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
});
