import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockCaptureException = vi.fn();
const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mocks.logError,
  logInfo: mocks.logInfo,
  logWarning: mocks.logWarning,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({ select: vi.fn(() => Promise.resolve({ data: [], error: null })) })),
    rpc: mocks.rpc,
  })),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/webhook-alerts", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/webhook-alerts", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret" };
    mocks.rpc.mockResolvedValue({ data: [], error: null });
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

  it("returns zero captures when there are no recent webhook failures", async () => {
    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, failures: 0, sentryCaptures: 0 });
    expect(mocks.rpc).toHaveBeenCalledWith("get_webhook_failure_digest", { cutoff_ts: expect.any(String) });
    expect(mocks.logInfo).toHaveBeenCalledWith(
      "Webhook alert digest: 0 failures in last 6h",
      expect.objectContaining({ action: "cron:webhook-alerts" }),
    );
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("captures one Sentry issue per webhook provider with grouped events", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          provider: "givebutter",
          failure_count: 3,
          recent_events: [{ event_type: "transaction", error_message: "bad signature", created_at: "2026-01-01" }],
        },
        {
          provider: "resend",
          failure_count: 2,
          recent_events: [],
        },
      ],
      error: null,
    });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      success: true,
      failures: 5,
      providers: { givebutter: 3, resend: 2 },
      sentryCaptures: 2,
    });
    expect(mocks.logWarning).toHaveBeenCalledWith(
      "Webhook alert digest: 5 failures in last 6h",
      expect.objectContaining({ action: "cron:webhook-alerts" }),
    );
    expect(mockCaptureException).toHaveBeenCalledTimes(2);
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Webhook failures: 3 from givebutter in last 6h" }),
      expect.objectContaining({
        tags: { provider: "givebutter", cron: "webhook-alerts" },
        extra: expect.objectContaining({ failure_count: 3 }),
      }),
    );
  });

  it("returns 500 and captures when the failure digest RPC fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("rpc failed") });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "rpc failed" });
    expect(mockCaptureException).toHaveBeenCalledWith(expect.any(Error));
  });
});
