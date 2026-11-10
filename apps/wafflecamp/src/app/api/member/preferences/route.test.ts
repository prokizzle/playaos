import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

const mockServiceFrom = vi.fn();

vi.mock("@/lib/playaos", async () => {
  const { buildPreferencesDomain } = await import("@/lib/playaos/domains/preferences");
  return {
    getPlayaos: () => ({
      preferences: buildPreferencesDomain(() => {
        throw new Error("REST not expected");
      }, "legacy"),
    }),
  };
});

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

function buildUpdateChain(
  selectResult: { data: { id: string }[] | null; error: unknown } = {
    data: [{ id: "user-1" }],
    error: null,
  },
) {
  const chain = {
    eq: vi.fn(),
    select: vi.fn(),
  };

  chain.eq.mockImplementation(() => chain);
  chain.select.mockResolvedValue(selectResult);

  return chain;
}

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

/** PATCH with `adminNotifications`: read row via `.maybeSingle()`, then `update().eq().select(\"id\")`. */
function patchProfileRowMocks(
  profileRow: {
    admin_notification_prefs: Record<string, boolean> | null;
    role: string;
    admin_roles?: unknown[] | null;
    is_developer?: boolean | null;
    updated_at: string;
  },
  mockUpdate: ReturnType<typeof vi.fn>,
) {
  mockUpdate.mockReturnValue(buildUpdateChain());
  mockServiceFrom.mockReturnValue({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: profileRow, error: null }),
      })),
    })),
    update: mockUpdate,
  });
}

/** PATCH email-only path: single `update().eq().select(\"id\")` (no prior SELECT). */
function patchEmailOnlyMocks(
  mockUpdate: ReturnType<typeof vi.fn>,
  selectResult: { data: { id: string }[] | null; error: unknown } = {
    data: [{ id: "user-1" }],
    error: null,
  },
) {
  mockUpdate.mockReturnValue(buildUpdateChain(selectResult));
  mockServiceFrom.mockReturnValue({
    update: mockUpdate,
  });
}

const PATCH_PROFILE_MEMBER_ROW = {
  admin_notification_prefs: null,
  role: "member",
  admin_roles: [] as unknown[],
  is_developer: false,
};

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
          maybeSingle: () => ({
            data: {
              email_marketing_opt_in: true,
              admin_notification_prefs: null,
              role: "member",
              admin_roles: null,
              is_developer: false,
              updated_at: "2026-05-12T00:00:00.000Z",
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
          maybeSingle: () => ({
            data: {
              email_marketing_opt_in: false,
              admin_notification_prefs: { applications: true, payments: false, shifts: true, logistics: true },
              role: "admin",
              admin_roles: null,
              is_developer: false,
              updated_at: "2026-05-12T00:00:00.000Z",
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
      shiftCoverageAlerts: false,
    });
  });

  // --- Branch coverage: line 32 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 32 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 44 `if (!profile)` true branch ---
  it("returns 404 when profile is null (line 44 true branch)", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({ data: null, error: null }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
  });

  it("returns 500 when Supabase reports a read failure (PGRST116)", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({
            data: null,
            error: { code: "PGRST116", message: "No rows" },
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch profile");
  });

  it("returns 500 when profile query fails with a non-PGRST116 error", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({
            data: null,
            error: { code: "57014", message: "statement timeout" },
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch profile");
  });

  // --- Branch coverage: line 49 `?? false` right side ---
  it("returns emailMarketingOptIn: false when stored value is null (line 49 ?? branch)", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({
            data: {
              email_marketing_opt_in: null,
              admin_notification_prefs: null,
              role: "member",
              admin_roles: null,
              is_developer: false,
              updated_at: "2026-05-12T00:00:00.000Z",
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.emailMarketingOptIn).toBe(false);
  });

  // --- Branch coverage: line 54 `?? {...}` right side (admin with null admin_notification_prefs) ---
  it("uses default admin notification prefs when admin_notification_prefs is null (line 54 ?? branch)", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({
            data: {
              email_marketing_opt_in: true,
              admin_notification_prefs: null,
              role: "admin",
              admin_roles: null,
              is_developer: false,
              updated_at: "2026-05-12T00:00:00.000Z",
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.adminNotifications).toEqual({
      applications: true,
      payments: true,
      shifts: true,
      logistics: false,
      shiftCoverageAlerts: false,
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

    const mockUpdate = vi.fn();
    patchEmailOnlyMocks(mockUpdate);

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(200);

    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg.email_marketing_opt_in).toBe(true);
    expect(updateArg.marketing_opt_in_at).toBeDefined();
    expect(updateArg.marketing_opt_out_at).toBeUndefined();
  });

  it("updates communication preferences (opt out)", async () => {
    mockAuth();

    const mockUpdate = vi.fn();
    patchEmailOnlyMocks(mockUpdate);

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: false }));
    expect(res.status).toBe(200);

    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg.email_marketing_opt_in).toBe(false);
    expect(updateArg.marketing_opt_out_at).toBeDefined();
    expect(updateArg.marketing_opt_in_at).toBeUndefined();
  });

  it("returns 409 when email-only update matches no profile row", async () => {
    mockAuth();

    const mockUpdate = vi.fn();
    patchEmailOnlyMocks(mockUpdate, { data: [], error: null });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(409);
  });

  it("returns 500 when the admin-notifications profile read rejects", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockRejectedValue(new Error("upstream read failure")),
        })),
      })),
      update: vi.fn(),
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Internal server error" });
  });

  it("returns 500 when profile row has null updated_at for admin notifications merge", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              admin_notification_prefs: null,
              role: "admin",
              admin_roles: [],
              is_developer: false,
              updated_at: null,
            },
            error: null,
          }),
        })),
      })),
      update: vi.fn(),
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Internal server error" });
  });

  it("updates admin notification prefs for admin users", async () => {
    mockAuth();

    const mockUpdate = vi.fn();
    patchProfileRowMocks(
      {
        admin_notification_prefs: { shiftCoverageAlerts: true },
        role: "admin",
        admin_roles: [],
        is_developer: false,
        updated_at: "2026-05-12T00:00:00.000Z",
      },
      mockUpdate,
    );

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
      shiftCoverageAlerts: true,
    });
  });

  it("defaults shiftCoverageAlerts to false when merging partial admin notifications onto empty stored prefs", async () => {
    mockAuth();

    const mockUpdate = vi.fn();
    patchProfileRowMocks(
      {
        admin_notification_prefs: null,
        role: "admin",
        admin_roles: [],
        is_developer: false,
        updated_at: "2026-05-12T00:00:00.000Z",
      },
      mockUpdate,
    );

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
      shiftCoverageAlerts: false,
    });
  });

  it("returns 403 when non-admin tries to set admin notifications", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: PATCH_PROFILE_MEMBER_ROW, error: null }),
        })),
      })),
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );
    expect(res.status).toBe(403);
  });

  // --- Branch coverage: line 81 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 81 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: true }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 112 `if (!adminValidated.success)` true branch ---
  it("returns 400 when adminNotifications has invalid format (line 112 true branch)", async () => {
    mockAuth();

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              admin_notification_prefs: null,
              role: "admin",
              admin_roles: [],
              is_developer: false,
              updated_at: "2026-05-12T00:00:00.000Z",
            },
            error: null,
          }),
        })),
      })),
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: "yes" }, // boolean required, string fails validation
      }),
    );
    expect(res.status).toBe(400);
  });

  // --- Branch coverage: GET catch block (lines 65-66) ---
  it("returns 500 when profile query throws unexpectedly (lines 65-66 GET catch branch)", async () => {
    mockAuth();
    mockServiceFrom.mockImplementation(() => {
      throw new Error("DB timeout");
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal server error");
  });

  it("returns 409 when admin notifications change concurrently", async () => {
    mockAuth();

    const mockUpdate = vi.fn();
    mockUpdate.mockReturnValue(
      buildUpdateChain({
        data: [],
        error: null,
      }),
    );
    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              admin_notification_prefs: null,
              role: "admin",
              admin_roles: [],
              is_developer: false,
              updated_at: "2026-05-12T00:00:00.000Z",
            },
            error: null,
          }),
        })),
      })),
      update: mockUpdate,
    });

    const res = await PATCH(
      makePatchRequest({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    );

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "Preferences changed while saving, please retry" });
  });
});

// PATCH describe block continues below with existing tests
describe("PATCH /api/member/preferences — catch branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch coverage: line 128 `err instanceof Error` false branch ---
  it("returns Internal server error when update returns a non-Error error object (line 128 false branch)", async () => {
    mockAuth();

    const mockUpdate = vi.fn();
    patchEmailOnlyMocks(mockUpdate, {
      data: null,
      error: { message: "db constraint", code: "23505" },
    });

    const res = await PATCH(makePatchRequest({ emailMarketingOptIn: false }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Internal server error" });
  });
});
