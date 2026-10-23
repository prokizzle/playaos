import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockFrom = vi.fn();
const mockSendEmail = vi.fn().mockResolvedValue({ data: { id: "msg-1" }, error: null });

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockFrom }),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/email/templates/broadcast", () => ({
  BroadcastEmail: (props: Record<string, string>) => `broadcast-${props.firstName}`,
}));

vi.mock("@sentry/nextjs", () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/application-audit", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/application-audit", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", NEXT_PUBLIC_APP_URL: "https://test.example.com" };
  });

  it("returns 500 when CRON_SECRET is not configured", async () => {
    process.env.CRON_SECRET = "";
    const res = await GET(makeRequest("Bearer anything"));
    expect(res.status).toBe(500);
  });

  it("returns 401 when authorization header is wrong", async () => {
    const res = await GET(makeRequest("Bearer wrong"));
    expect(res.status).toBe(401);
  });

  it("returns zero desync when no applications are in interview_scheduled", async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({ data: [], error: null }),
      }),
    }));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, desyncCount: 0, emailSent: false });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("detects desync'd applications and sends admin digest", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [
                {
                  id: "app-1",
                  user_id: "user-1",
                  profiles: { first_name: "Jane", last_name: "Doe", email: "jane@test.com" },
                },
                {
                  id: "app-2",
                  user_id: "user-2",
                  profiles: { first_name: "Bob", last_name: "Smith", email: "bob@test.com" },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({
              eq: () => ({
                gt: () => ({
                  // Only app-1 has a valid booking
                  data: [{ application_id: "app-1" }],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      // profiles (admins)
      return {
        select: () => ({
          eq: () => ({
            data: [{ first_name: "Admin", email: "admin@test.com" }],
            error: null,
          }),
        }),
      };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.desyncCount).toBe(1); // Only app-2 is desync'd
    expect(body.emailSent).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "admin@test.com",
        emailType: "broadcast",
      }),
    );
  });

  it("skips email when all applications have valid bookings", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [
                {
                  id: "app-1",
                  user_id: "user-1",
                  profiles: { first_name: "Jane", last_name: "Doe", email: "jane@test.com" },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({
              eq: () => ({
                gt: () => ({
                  data: [{ application_id: "app-1" }],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return { select: () => ({ in: () => ({ data: [], error: null }) }) };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    const body = await res.json();
    expect(body.desyncCount).toBe(0);
    expect(body.emailSent).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("handles database error gracefully", async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({ data: null, error: { message: "DB error" } }),
      }),
    }));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });

  // --- Branch coverage: `if (skip)` true branch (preview environment) ---
  it("skips cron job in non-production Vercel environment (preview)", async () => {
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";

    try {
      const res = await GET(makeRequest("Bearer test-secret"));
      const body = await res.json();
      expect(body.skipped).toBe(true);
    } finally {
      process.env.VERCEL_ENV = originalVercelEnv;
    }
  });

  // --- Branch coverage: CRON_SECRET `?.` undefined branch ---
  it("returns 500 when CRON_SECRET is not set at all (line 24 ?. branch)", async () => {
    const prev = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;

    try {
      const res = await GET(makeRequest("Bearer anything"));
      expect(res.status).toBe(500);
    } finally {
      process.env.CRON_SECRET = prev;
    }
  });

  // --- Branch coverage: line 46 `!scheduledApps` true branch (null data, no error) ---
  it("returns zero desync when scheduledApps is null (line 46 !scheduledApps branch)", async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({ data: null, error: null }),
      }),
    }));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, desyncCount: 0, emailSent: false });
  });

  // --- Branch coverage: line 61 `validBookings ?? []` right side (null bookings) ---
  it("treats all applications as desync'd when validBookings is null (line 61 ?? branch)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [
                {
                  id: "app-1",
                  user_id: "user-1",
                  profiles: { first_name: "Jane", last_name: "Doe", email: "jane@test.com" },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: null, error: null }) }) }), // null → ?? []
          }),
        };
      }
      // admins
      return {
        select: () => ({
          eq: () => ({ data: [{ first_name: "Admin", email: "admin@test.com" }], error: null }),
        }),
      };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    const body = await res.json();
    expect(body.desyncCount).toBe(1); // app-1 treated as desync'd
  });

  // --- Branch coverage: line 76 `profile ? ... : "Unknown"` false + line 77 `?? "no email"` right side ---
  it("uses 'Unknown'/'no email' fallbacks when app profile is null (lines 76-77 branches)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [{ id: "app-null-profile", user_id: "user-x", profiles: null }],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: [], error: null }) }) }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ data: [{ first_name: "Admin", email: "admin@test.com" }], error: null }),
        }),
      };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body.desyncCount).toBe(1);
  });

  // --- Branch coverage: line 99 `admins && admins.length > 0` false branch (empty admins) ---
  it("returns emailSent: false when no admins to notify (line 99 false branch)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [{ id: "app-1", user_id: "u1", profiles: { first_name: "X", last_name: "Y", email: "x@x.com" } }],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: [], error: null }) }) }),
          }),
        };
      }
      // Empty admins
      return {
        select: () => ({
          eq: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    const body = await res.json();
    expect(body.desyncCount).toBe(1);
    expect(body.emailSent).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  // --- Branch coverage: line 106 `admin.first_name ?? "Admin"` right side ---
  it("uses 'Admin' fallback when first_name is null (line 106 ?? branch)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [{ id: "app-1", user_id: "u1", profiles: { first_name: "A", last_name: "B", email: "a@b.com" } }],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: [], error: null }) }) }),
          }),
        };
      }
      // Admin with null first_name
      return {
        select: () => ({
          eq: () => ({ data: [{ first_name: null, email: "admin@test.com" }], error: null }),
        }),
      };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ react: expect.stringContaining("broadcast-Admin") }),
    );
  });

  it("logs errors for rejected email sends (sendEmail failure)", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockSendEmail.mockRejectedValueOnce(new Error("SMTP failure"));

    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [
                {
                  id: "app-99",
                  user_id: "user-99",
                  profiles: { first_name: "Test", last_name: "Desynced", email: "desynced@test.com" },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: [], error: null }) }) }),
          }),
        };
      }
      // profiles (admins)
      return {
        select: () => ({
          eq: () => ({
            data: [{ first_name: "Admin", email: "admin@test.com" }],
            error: null,
          }),
        }),
      };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.desyncCount).toBe(1);
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "cron:application-audit.sendEmail" }),
    );
  });
});

describe("GET /api/cron/application-audit — remaining error branches", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", NEXT_PUBLIC_APP_URL: "https://test.example.com" };
  });

  afterEach(() => {
    process.env = ORIGINAL_ENV;
  });

  // Branch 6 arm 0 (line 59): if (bookingError) throw bookingError — TRUE arm
  it("returns 500 when interview_bookings query fails (line 59 arm 0)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [{ id: "app-1", user_id: "u1", profiles: { first_name: "A", last_name: "B", email: "a@b.com" } }],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: null, error: { message: "Booking query failed" } }) }) }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ data: [], error: null }) }) };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });

  // Branch 11 arm 0 (line 97): if (adminError) throw adminError — TRUE arm
  it("returns 500 when admins query fails (line 97 arm 0)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: () => ({
            eq: () => ({
              data: [{ id: "app-2", user_id: "u2", profiles: null }],
              error: null,
            }),
          }),
        };
      }
      if (table === "interview_bookings") {
        return {
          select: () => ({
            in: () => ({ eq: () => ({ gt: () => ({ data: [], error: null }) }) }),
          }),
        };
      }
      // profiles (admins) returns error
      return { select: () => ({ eq: () => ({ data: null, error: { message: "Admin query failed" } }) }) };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });

  // Branch 17 arm 0 (line 133): error instanceof Error — TRUE arm (actual JS Error thrown)
  it("returns error.message when caught error is an Error instance (line 133 arm 0)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected DB crash");
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Unexpected DB crash");
  });
});
