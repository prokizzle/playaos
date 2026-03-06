import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryApplicationsFindMany = vi.fn();
const mockQueryInterviewBookingsFindMany = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      applications: { findMany: (...args: unknown[]) => mockQueryApplicationsFindMany(...args) },
      interviewBookings: { findMany: (...args: unknown[]) => mockQueryInterviewBookingsFindMany(...args) },
    },
  },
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
    mockQueryApplicationsFindMany.mockResolvedValue([]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, desyncCount: 0 });
  });

  it("detects desync'd applications and logs warning", async () => {
    mockQueryApplicationsFindMany.mockResolvedValue([
      { id: "app-1", userId: "user-1" },
      { id: "app-2", userId: "user-2" },
    ]);
    // Only app-1 has a valid booking
    mockQueryInterviewBookingsFindMany.mockResolvedValue([{ applicationId: "app-1" }]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.desyncCount).toBe(1); // Only app-2 is desync'd
    expect(body.success).toBe(true);
  });

  it("returns zero desync when all applications have valid bookings", async () => {
    mockQueryApplicationsFindMany.mockResolvedValue([
      { id: "app-1", userId: "user-1" },
    ]);
    mockQueryInterviewBookingsFindMany.mockResolvedValue([{ applicationId: "app-1" }]);

    const res = await GET(makeRequest("Bearer test-secret"));
    const body = await res.json();
    expect(body.desyncCount).toBe(0);
    expect(body.success).toBe(true);
  });

  it("handles database error gracefully", async () => {
    mockQueryApplicationsFindMany.mockRejectedValue(new Error("DB error"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });
});
