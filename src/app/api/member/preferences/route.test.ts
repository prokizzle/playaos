import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockServiceFrom = vi.fn();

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

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom }),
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
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: {} as any,
    error: null,
  });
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

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              email_marketing_opt_in: true,
              admin_notification_prefs: null,
              role: "member",
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.emailMarketingOptIn).toBe(true);
    expect(body.adminNotifications).toBeUndefined();
  });

  it("includes admin notification prefs for admin users", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              email_marketing_opt_in: false,
              admin_notification_prefs: { applications: true, payments: false, shifts: true, logistics: true },
              role: "admin",
            },
            error: null,
          }),
        }),
      }),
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

    const mockUpdate = vi.fn().mockReturnValue({
      eq: () => ({ error: null }),
    });
    mockServiceFrom.mockReturnValue({ update: mockUpdate });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(200);

    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg.email_marketing_opt_in).toBe(true);
    expect(updateArg.marketing_opt_in_at).toBeDefined();
    expect(updateArg.marketing_opt_out_at).toBeUndefined();
  });

  it("updates communication preferences (opt out)", async () => {
    mockAuth();

    const mockUpdate = vi.fn().mockReturnValue({
      eq: () => ({ error: null }),
    });
    mockServiceFrom.mockReturnValue({ update: mockUpdate });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: false }));
    expect(res.status).toBe(200);

    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg.email_marketing_opt_in).toBe(false);
    expect(updateArg.marketing_opt_out_at).toBeDefined();
    expect(updateArg.marketing_opt_in_at).toBeUndefined();
  });

  it("updates admin notification prefs for admin users", async () => {
    mockAuth();

    let callCount = 0;
    const mockUpdate = vi.fn().mockReturnValue({
      eq: () => ({ error: null }),
    });
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Role check query
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { role: "admin" }, error: null }),
            }),
          }),
        };
      }
      // Update query
      return { update: mockUpdate };
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: false, shifts: true, logistics: false },
      }),
    );
    expect(res.status).toBe(200);

    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg.admin_notification_prefs).toEqual({
      applications: true,
      payments: false,
      shifts: true,
      logistics: false,
    });
  });

  it("returns 403 when non-admin tries to set admin notifications", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { role: "member" }, error: null }),
        }),
      }),
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );
    expect(res.status).toBe(403);
  });
});
