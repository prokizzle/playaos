import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockFrom = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockFrom }),
}));

vi.mock("@sentry/nextjs", () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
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
    expect(body).toEqual({ success: true, desyncCount: 0 });
  });

  it("detects desync'd applications and logs warning", async () => {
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
      return { select: () => ({ in: () => ({ data: [], error: null }) }) };
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.desyncCount).toBe(1); // Only app-2 is desync'd
    expect(body.success).toBe(true);
  });

  it("returns zero desync when all applications have valid bookings", async () => {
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
    expect(body.success).toBe(true);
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
});
