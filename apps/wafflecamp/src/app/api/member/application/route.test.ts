import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    assertApplicationProfileSync: vi.fn(),
    assertValidProfileTransition: vi.fn(),
  };
});

const mockServiceSingle = vi.fn();
const mockServiceStatusEq = vi.fn(() => ({ select: () => ({ maybeSingle: mockServiceSingle }) }));
const mockServiceEq = vi.fn(() => ({ eq: mockServiceStatusEq }));
const mockServiceUpdate = vi.fn(() => ({ eq: mockServiceEq }));
const mockServiceFrom = vi.fn(() => ({ update: mockServiceUpdate }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({ from: mockServiceFrom })),
}));

const mockGetProfileById = vi.fn();
vi.mock("@/lib/queries", () => ({
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST, PATCH, PUT } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/application", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/application", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function makePatchRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/application", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const mockApplication = {
  id: "app-1",
  status: "pending",
  draft_step: null,
  submitted_at: "2024-01-15T12:00:00Z",
  year: new Date().getFullYear(),
  how_heard: "friend",
  burning_man_before: true,
  shelter_type: "shiftpod_tent",
  shelter_mates: null,
  ticket_status: "have_ticket",
  build_available: true,
  build_arrival: null,
  build_skills: null,
  birthday: "1990-01-15",
  strike_available: false,
  strike_departure: null,
  strike_help: null,
  why_join: "I love community",
  agrees_to_principles: true,
  interview_scheduled_at: null,
  interviewed_at: null,
  decision: null,
  rejection_reason: null,
};

const mockProfileRow = {
  name: "Jane Doe",
  email: "jane@example.com",
  phone: "555-1234",
  birthday: "1990-01-15",
  home_city: "Portland",
  status: "pending",
  role: "applicant",
};

const validApplicationBody = {
  firstName: "Jane",
  lastName: "Doe",
  phone: "555-1234-5678",
  howHeard: "friend",
  burningManBefore: "yes",
  shelterType: "shiftpod_tent",
  ticketStatus: "have_ticket",
  buildAvailable: true,
  strikeAvailable: false,
  aboutYourself: "I love community and want to contribute to this amazing camp experience!",
  agreesToPrinciples: true as const,
};

function makeFromMock({
  application = mockApplication,
  appError = null,
  profile = mockProfileRow,
  existing = null as { id: string; status: string } | null,
  insertResult = { data: { id: "app-new" }, error: null },
  updateResult = { data: { id: "app-1" }, error: null },
}: {
  application?: typeof mockApplication | null;
  appError?: Record<string, unknown> | null;
  profile?: typeof mockProfileRow | null;
  existing?: { id: string; status: string } | null;
  insertResult?: { data: { id: string } | null; error: Error | null };
  updateResult?: { data: { id: string } | null; error: Error | null };
} = {}) {
  let callCount = 0;
  return vi.fn((table: string) => {
    if (table === "applications") {
      callCount++;
      const call = callCount;
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () =>
                call === 1 ? { data: application, error: appError } : { data: existing, error: null },
            }),
          }),
        }),
        insert: () => ({
          select: () => ({
            single: () => insertResult,
          }),
        }),
        update: () => ({
          eq: () => ({
            select: () => ({
              single: () => updateResult,
            }),
          }),
        }),
      };
    }
    if (table === "profiles") {
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: profile, error: null }),
            maybeSingle: () => ({ data: null, error: null }),
          }),
          maybeSingle: () => ({ data: null, error: null }),
        }),
        update: () => ({ eq: () => ({ error: null }) }),
      };
    }
    return {};
  });
}

function mockAuth(from = makeFromMock()) {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from } as any,
    error: null,
  });
}

// =============================================================================
// GET /api/member/application
// =============================================================================

describe("GET /api/member/application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProfileById.mockResolvedValue({ data: { status: "pending" }, error: null });
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns application data when application exists", async () => {
    mockAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasApplication).toBe(true);
    expect(body.application.id).toBe("app-1");
    expect(body.application.status).toBe("pending");
    expect(body.application.burningManBefore).toBe("yes");
    expect(body.application.birthday).toBe("1990-01-15");
    expect(body.profile.firstName).toBe("Jane");
    expect(body.profile.lastName).toBe("Doe");
    expect(body.profile.birthday).toBe("1990-01-15");
    expect(body.profile.homeCity).toBe("Portland");
  });

  it("returns empty state when no application found (line 126-140)", async () => {
    mockAuth(makeFromMock({ application: null }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.hasApplication).toBe(false);
    expect(body.application).toBeNull();
    expect(body.profile.firstName).toBe("Jane");
  });

  it("returns empty firstName/lastName when profile name is null (line 122-124)", async () => {
    mockAuth(makeFromMock({ application: null, profile: { ...mockProfileRow, name: null as unknown as string } }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.profile.firstName).toBe("");
    expect(body.profile.lastName).toBe("");
  });

  it("maps burningManBefore false to 'no' (line 153 false branch)", async () => {
    const falseApp = { ...mockApplication, burning_man_before: false };
    mockAuth(makeFromMock({ application: falseApp }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.application.burningManBefore).toBe("no");
  });

  it("returns 500 when appError is set (line 110-111 throw)", async () => {
    mockAuth(makeFromMock({ appError: { message: "query failed" } }));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch application" });
  });

  it("returns 500 when unexpected error thrown (catch block)", async () => {
    const throwingFrom = vi.fn().mockImplementation(() => {
      throw new Error("DB error");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: throwingFrom } as any,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });
});

// =============================================================================
// POST /api/member/application
// =============================================================================

describe("POST /api/member/application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProfileById.mockResolvedValue({ data: { status: "registered" }, error: null });
    mockServiceSingle.mockResolvedValue({ data: { id: "user-1" }, error: null });
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid schema (line 201-203)", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ firstName: "J" })); // Too short for aboutYourself
    expect(res.status).toBe(400);
  });

  it("returns 400 when submitted homeCity is blank", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ ...validApplicationBody, homeCity: " " }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when submitted firstName is blank", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ ...validApplicationBody, firstName: " " }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "First name is required" });
  });

  it("returns 400 when application already submitted (line 215-217)", async () => {
    mockGetProfileById.mockResolvedValueOnce({ data: { status: "pending" }, error: null });
    const from = makeFromMock({ existing: { id: "app-1", status: "pending" } });
    // Override: first call returns null (no app yet), second call returns existing with status pending
    let firstCall = true;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        if (firstCall) {
          firstCall = false;
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => ({ data: { id: "app-1", status: "pending" }, error: null }),
                }),
              }),
            }),
          };
        }
      }
      return from(table);
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("already submitted");
  });

  it("completes a saved pending application after a failed profile write without rewriting it", async () => {
    const from = makeFromMock();
    mockAuth(from);

    const response = await POST(makePostRequest(validApplicationBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true, applicationId: "app-1" });
    expect(from).toHaveBeenCalledExactlyOnceWith("applications");
    expect(mockServiceUpdate).toHaveBeenCalledExactlyOnceWith({ status: "pending" });
    expect(mockServiceStatusEq).toHaveBeenCalledExactlyOnceWith("status", "registered");
  });

  it("creates new application when none exists (line 261-262)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: null, error: null }),
            }),
          }),
          update: () => ({ eq: () => ({ error: null }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.applicationId).toBe("app-new");
  });

  it("uses the service client only for the authenticated user's pending status", async () => {
    const memberUpdate = vi.fn((payload: Record<string, unknown>) => ({
      eq: () => ({ error: "status" in payload ? new Error("42501: admin-managed status") : null }),
    }));
    const insert = vi.fn(() => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }));
    const from = vi.fn((table: string) =>
      table === "profiles"
        ? { update: memberUpdate }
        : {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
            insert,
          },
    );
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: { from },
      error: null,
    } as unknown as Awaited<ReturnType<typeof getAuthenticatedUser>>);

    const response = await POST(makePostRequest({ ...validApplicationBody, status: "active", user_id: "other-user" }));

    expect(response.status).toBe(200);
    expect(memberUpdate).toHaveBeenCalledTimes(1);
    expect(memberUpdate.mock.calls[0][0]).not.toHaveProperty("status");
    expect(mockServiceFrom).toHaveBeenCalledWith("profiles");
    expect(mockServiceUpdate).toHaveBeenCalledExactlyOnceWith({ status: "pending" });
    expect(mockServiceEq).toHaveBeenCalledExactlyOnceWith("id", "user-1");
    expect(mockServiceStatusEq).toHaveBeenCalledExactlyOnceWith("status", "registered");
  });

  it("does not write an application when the profile transition is invalid", async () => {
    const { assertValidProfileTransition } = await import("@/lib/contracts");
    vi.mocked(assertValidProfileTransition).mockImplementationOnce(() => {
      throw new Error("Invalid profile status transition");
    });
    mockGetProfileById.mockResolvedValueOnce({ data: { status: "active" }, error: null });
    const from = vi.fn(() => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
    }));
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: { from },
      error: null,
    } as unknown as Awaited<ReturnType<typeof getAuthenticatedUser>>);

    expect((await POST(makePostRequest(validApplicationBody))).status).toBe(500);
    expect(from).toHaveBeenCalledExactlyOnceWith("applications");
    expect(mockServiceUpdate).not.toHaveBeenCalled();
  });

  it("accepts mobile submissions that omit birthday", async () => {
    let insertedPayload: Record<string, unknown> | null = null;
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: (payload: Record<string, unknown>) => {
            insertedPayload = payload;
            return { select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) };
          },
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makePostRequest(validApplicationBody));

    expect(res.status).toBe(200);
    expect(insertedPayload).not.toHaveProperty("birthday");
    expect(profileUpdates[0]).not.toHaveProperty("birthday");
  });

  it("persists birthday when mobile submissions include it", async () => {
    let insertedPayload: Record<string, unknown> | null = null;
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: (payload: Record<string, unknown>) => {
            insertedPayload = payload;
            return { select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) };
          },
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makePostRequest({ ...validApplicationBody, birthday: "1990-01-15" }));

    expect(res.status).toBe(200);
    expect(insertedPayload).toMatchObject({ birthday: "1990-01-15" });
    expect(profileUpdates[0]).toMatchObject({ birthday: "1990-01-15" });
  });

  it("persists trimmed profile fields when submitting an application", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(
      makePostRequest({ ...validApplicationBody, firstName: " Jane ", lastName: " Doe ", homeCity: "Portland" }),
    );

    expect(res.status).toBe(200);
    expect(profileUpdates[0]).toMatchObject({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234-5678",
      home_city: "Portland",
    });
    expect(profileUpdates[0]).not.toHaveProperty("name");
  });

  it("updates existing draft when re-submitting (line 259 true branch)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          // First call: check existing — returns a draft
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: { id: "app-draft", status: "draft" }, error: null }) }),
              }),
            }),
          };
        }
        // Second call: update existing draft
        return {
          update: () => ({
            eq: () => ({
              select: () => ({
                single: () => ({ data: { id: "app-draft" }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
          }),
          update: () => ({ eq: () => ({ error: null }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.applicationId).toBe("app-draft");
  });

  it("returns 500 when insert/update returns an error (line 266 true branch)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({
            select: () => ({
              single: () => ({ data: null, error: new Error("insert constraint") }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
          }),
          update: () => ({ eq: () => ({ error: null }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(500);
  });

  it("returns 500 when insert throws (catch block)", async () => {
    const throwingFrom = vi.fn().mockImplementation(() => {
      throw new Error("Insert failed");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: throwingFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to submit application" });
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 194 right arm)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest(validApplicationBody));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("resolves referralCode and uses referrer id when referrer found (line 221 TRUE, line 227 left arm)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return { insert: () => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }) };
      }
      if (table === "profiles") {
        return {
          // restrictToEligibleReferrers(): .select().eq("referral_code", …).in("role", …)
          select: () => ({
            eq: () => ({ in: () => ({ maybeSingle: () => ({ data: { id: "referrer-1" }, error: null }) }) }),
          }),
          update: () => ({ eq: () => ({ error: null }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest({ ...validApplicationBody, referralCode: "ABC123" }));
    expect(res.status).toBe(200);
    expect((await res.json()).applicationId).toBe("app-new");
  });

  it("uses null when referralCode provided but referrer not found (line 227 right arm)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return { insert: () => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }) };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({ in: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }),
          }),
          update: () => ({ eq: () => ({ error: null }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await POST(makePostRequest({ ...validApplicationBody, referralCode: "MISSING" }));
    expect(res.status).toBe(200);
  });

  it("rejects a missing profile before writing the application", async () => {
    mockAuth(makeFromMock({ application: null }));
    mockGetProfileById.mockResolvedValueOnce({ data: null, error: null });

    expect((await POST(makePostRequest(validApplicationBody))).status).toBe(409);
    expect(mockServiceUpdate).not.toHaveBeenCalled();
  });

  it("rejects a status changed by an admin after validation", async () => {
    mockAuth(makeFromMock({ application: null }));
    mockServiceSingle.mockResolvedValueOnce({ data: null, error: null });

    const response = await POST(makePostRequest(validApplicationBody));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: "Profile status changed during submission" });
    expect(mockServiceStatusEq).toHaveBeenCalledExactlyOnceWith("status", "registered");
  });

  it("returns 500 when the submitted profile field update fails", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return { insert: () => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }) };
      }
      if (table === "profiles") {
        return {
          update: () => ({ eq: () => ({ error: new Error("profile update failed") }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makePostRequest(validApplicationBody));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to submit application" });
  });

  it("returns 500 when the pending status profile update fails", async () => {
    mockServiceSingle.mockResolvedValueOnce({ data: null, error: new Error("status update failed") });
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return { insert: () => ({ select: () => ({ single: () => ({ data: { id: "app-new" }, error: null }) }) }) };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => ({
            eq: () => ({
              error: "status" in payload ? new Error("status update failed") : null,
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makePostRequest(validApplicationBody));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to submit application" });
  });
});

// =============================================================================
// PATCH /api/member/application (draft save)
// =============================================================================

describe("PATCH /api/member/application", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid schema (line 301-303)", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({ draftStep: 99 })); // draftStep must be 1-5
    expect(res.status).toBe(400);
  });

  it("returns 400 when draftStep is not an integer", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({ draftStep: 2.5 }));
    expect(res.status).toBe(400);
  });

  it("accepts draftStep 0 for mobile first-step autosaves", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 0 }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ applicationId: "draft-new" });
  });

  it("accepts mobile draft saves that omit birthday", async () => {
    let insertedPayload: Record<string, unknown> | null = null;
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: (payload: Record<string, unknown>) => {
            insertedPayload = payload;
            return { select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1 }));

    expect(res.status).toBe(200);
    expect(insertedPayload).not.toHaveProperty("birthday");
  });

  it("clears birthday when mobile draft save sends an empty birthday", async () => {
    let updatePayload: Record<string, unknown> | null = null;
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft", status: "draft" }, error: null }),
                }),
              }),
            }),
          };
        }
        return {
          update: (payload: Record<string, unknown>) => {
            updatePayload = payload;
            return {
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: () => ({ data: { id: "app-draft" }, error: null }),
                  }),
                }),
              }),
            };
          },
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, birthday: "" }));

    expect(res.status).toBe(200);
    expect(updatePayload).toMatchObject({ birthday: null });
    expect(profileUpdates).toEqual([{ birthday: null }]);
  });

  it("accepts draftStep 6 for the mobile wizard", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 6 }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ applicationId: "draft-new" });
  });

  it("returns 400 when draft homeCity is blank", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({ draftStep: 1, homeCity: " " }));
    expect(res.status).toBe(400);
  });

  it("saves draft for new application (line 357-363)", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 1, firstName: "Jane", lastName: "Doe" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(profileUpdates).toEqual([{ first_name: "Jane", last_name: "Doe" }]);
  });

  it("returns 400 when trying to modify a submitted application (line 350-352)", async () => {
    let _callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        _callCount++;
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({ data: { id: "app-1", status: "pending" }, error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 2 }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Cannot modify a submitted application");
  });

  it("does not update profile fields when trying to modify a submitted application", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({ data: { id: "app-1", status: "pending" }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 2, phone: "555-0000", homeCity: "Portland" }));

    expect(res.status).toBe(400);
    expect(profileUpdates).toEqual([]);
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("updates existing draft when one already exists (line 356 true branch)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          // Check existing — returns existing draft
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft", status: "draft" }, error: null }),
                }),
              }),
            }),
          };
        }
        // Conditional update (status must still be draft)
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft" }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 2 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.applicationId).toBe("app-draft");
  });

  it("returns 500 when update returns an error (line 366 true branch)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft", status: "draft" }, error: null }),
                }),
              }),
            }),
          };
        }
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: () => ({ data: null, error: new Error("update constraint") }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 2 }));
    expect(res.status).toBe(500);
  });

  it("returns 400 when conditional update matches no draft row (concurrent submission)", async () => {
    let callCount = 0;
    let profileUpdateAttempted = false;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft", status: "draft" }, error: null }),
                }),
              }),
            }),
          };
        }
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: () => ({ data: null, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          update: () => {
            profileUpdateAttempted = true;
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 2, homeCity: "Portland" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Cannot modify a submitted application" });
    expect(profileUpdateAttempted).toBe(false);
  });

  it("updates draft after unique violation on concurrent insert", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        if (callCount === 2) {
          return {
            insert: () => ({
              select: () => ({
                single: () => ({ data: null, error: { code: "23505", message: "duplicate key" } }),
              }),
            }),
          };
        }
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: () => ({ data: { id: "app-raced" }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ applicationId: "app-raced" });
  });

  it("returns 400 when unique violation fallback update finds no draft row", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        if (callCount === 2) {
          return {
            insert: () => ({
              select: () => ({
                single: () => ({ data: null, error: { code: "23505", message: "duplicate key" } }),
              }),
            }),
          };
        }
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Cannot modify a submitted application" });
  });

  it("returns 500 when insert fails with a non-unique error", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({
            select: () => ({
              single: () => ({ data: null, error: { code: "42501", message: "permission denied" } }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to save draft" });
  });

  it("skips name update when neither firstName nor lastName provided (line 308 false branch)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    // No firstName or lastName — name update branch skipped
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(200);
  });

  it("updates phone when saved without name fields, including empty string clears", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, phone: "" }));

    expect(res.status).toBe(200);
    expect(profileUpdates).toEqual([{ phone: "" }]);
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("updates homeCity when saved without name fields", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, homeCity: "Portland" }));

    expect(res.status).toBe(200);
    expect(profileUpdates).toEqual([{ home_city: "Portland" }]);
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("saves draft when draft profile update fails", async () => {
    let callCount = 0;
    let insertAttempted = false;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              }),
            }),
          };
        }
        return {
          insert: () => {
            insertAttempted = true;
            return { select: () => ({ single: () => ({ data: { id: "draft-new" }, error: null }) }) };
          },
        };
      }
      if (table === "profiles") {
        return {
          update: () => ({ eq: () => ({ error: new Error("profile update failed") }) }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, homeCity: "Portland" }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, applicationId: "draft-new" });
    expect(insertAttempted).toBe(true);
  });

  it("returns 500 when unexpected error thrown (catch block)", async () => {
    const throwingFrom = vi.fn().mockImplementation(() => {
      throw new Error("DB error");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: throwingFrom } as any,
      error: null,
    });
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to save draft" });
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 294 right arm)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await PATCH(makePatchRequest({ draftStep: 1 }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("updates only last_name when draft includes lastName without firstName", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-1" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, lastName: "Smith" }));

    expect(res.status).toBe(200);
    expect(profileUpdates).toEqual([{ last_name: "Smith" }]);
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("updates only first_name when draft includes firstName without lastName", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return {
          insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-1" }, error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, firstName: "Jane" }));

    expect(res.status).toBe(200);
    expect(profileUpdates).toEqual([{ first_name: "Jane" }]);
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("clears draft name fields when firstName and lastName trim to empty strings", async () => {
    const profileUpdates: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }),
          };
        }
        return { insert: () => ({ select: () => ({ single: () => ({ data: { id: "draft-1" }, error: null }) }) }) };
      }
      if (table === "profiles") {
        return {
          update: (payload: Record<string, unknown>) => {
            profileUpdates.push(payload);
            return { eq: () => ({ error: null }) };
          },
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await PATCH(makePatchRequest({ draftStep: 1, firstName: " ", lastName: " " }));

    expect(res.status).toBe(200);
    expect(profileUpdates).toEqual([{ first_name: "", last_name: "" }]);
    expect(mockGetProfileById).not.toHaveBeenCalled();
  });

  it("covers all 13 optional field update assignments (lines 328-340 TRUE arms)", async () => {
    let callCount = 0;
    const mockFrom = vi.fn((table: string) => {
      if (table === "applications") {
        callCount++;
        if (callCount === 1) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft", status: "draft" }, error: null }),
                }),
              }),
            }),
          };
        }
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: () => ({ data: { id: "app-draft" }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });
    // All 13 optional fields provided — each `if (data.xxx !== undefined)` TRUE branch fires
    const res = await PATCH(
      makePatchRequest({
        draftStep: 2,
        howHeard: "friend",
        burningManBefore: "yes",
        shelterType: "shiftpod_tent",
        shelterMates: "Bob",
        ticketStatus: "have_ticket",
        buildAvailable: true,
        buildArrival: "2024-08-15",
        buildSkills: "woodworking",
        strikeAvailable: false,
        strikeDeparture: null,
        strikeHelp: "general labor",
        aboutYourself: "Love the community",
        agreesToPrinciples: true,
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).applicationId).toBe("app-draft");
  });
});

// =============================================================================
// PUT /api/member/application (delegates to PATCH)
// =============================================================================

describe("PUT /api/member/application", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated (delegates to PATCH)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const req = new Request("http://localhost/api/member/application", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ draftStep: 1 }),
    }) as unknown as NextRequest;
    const res = await PUT(req);
    expect(res.status).toBe(401);
  });
});
