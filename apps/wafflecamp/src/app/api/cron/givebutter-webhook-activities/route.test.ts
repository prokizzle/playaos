import type { NextRequest } from "next/server";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/cron-auth", () => ({
  authorizeCron: vi.fn(() => null),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

vi.mock("@/lib/givebutter/sync-webhook-activities", () => ({
  syncFailedWebhookActivities: vi.fn().mockResolvedValue({
    scanned: 0,
    inserted: 0,
    skipped: 0,
  }),
}));

import { GET } from "./route";

function mockRequest(): NextRequest {
  return {
    headers: new Map(),
    nextUrl: new URL("https://example.com/api/cron/givebutter-webhook-activities"),
  } as unknown as NextRequest;
}

describe("GET /api/cron/givebutter-webhook-activities", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("returns success when sync completes", async () => {
    vi.stubEnv("GIVEBUTTER_WEBHOOK_ID", "wh-abc");
    const res = await GET(mockRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
  });

  it("returns 500 with generic message when GIVEBUTTER_WEBHOOK_ID is missing", async () => {
    // Simulate env var not set
    vi.stubEnv("GIVEBUTTER_WEBHOOK_ID", undefined);
    const res = await GET(mockRequest());
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error).toBe("Server misconfigured");
    // Does not leak the specific env var name
    expect(body.error).not.toMatch(/GIVEBUTTER_WEBHOOK_ID/);
  });

  it("returns 500 with generic message when GIVEBUTTER_WEBHOOK_ID is empty string", async () => {
    vi.stubEnv("GIVEBUTTER_WEBHOOK_ID", "");
    const res = await GET(mockRequest());
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error).toBe("Server misconfigured");
  });
});
