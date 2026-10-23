import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCanRetry, mockExecuteRetry, mockLimit, mockLogError, mockOr, mockOrder } = vi.hoisted(() => ({
  mockCanRetry: vi.fn(),
  mockExecuteRetry: vi.fn(),
  mockLimit: vi.fn(),
  mockLogError: vi.fn(),
  mockOr: vi.fn(),
  mockOrder: vi.fn(),
}));

vi.mock("@/lib/email/retry-executor", () => ({
  canRetry: (...args: unknown[]) => mockCanRetry(...args),
  executeRetry: (...args: unknown[]) => mockExecuteRetry(...args),
}));

vi.mock("@/lib/email/retry-registry", () => ({
  getRetryableTemplateIds: () => ["payment_reminder", "application_received"],
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        or: mockOr,
      })),
    })),
  })),
}));

mockOr.mockImplementation(() => ({
  in: vi.fn(() => ({
    not: vi.fn(() => ({
      order: mockOrder,
    })),
  })),
}));

mockOrder.mockImplementation(() => ({
  limit: mockLimit,
}));

import { GET } from "./route";

const ORIGINAL_ENV = process.env;

function makeRequest(authHeader?: string): NextRequest {
  const headers = authHeader ? { authorization: authHeader } : undefined;
  return new Request("http://localhost/api/cron/email-retry", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/email-retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", VERCEL_ENV: "production" };
    mockCanRetry.mockReturnValue(true);
    mockExecuteRetry.mockResolvedValue(undefined);
    mockLimit.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    process.env = ORIGINAL_ENV;
  });

  it("skips in preview environments before checking auth", async () => {
    process.env.VERCEL_ENV = "preview";

    const response = await GET(makeRequest());
    const body = await response.json();

    expect(body).toMatchObject({ success: true, skipped: true, reason: "emails_disabled_in_preview" });
  });

  it("returns 500 when CRON_SECRET is missing", async () => {
    process.env.CRON_SECRET = "";

    const response = await GET(makeRequest("Bearer test-secret"));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Server misconfigured" });
    expect(mockLogError).toHaveBeenCalledWith("CRON_SECRET not configured", { action: "cron:email-retry" });
  });

  it("rejects unauthorized requests", async () => {
    const response = await GET(makeRequest("Bearer wrong"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns fetch errors from Supabase", async () => {
    const error = new Error("database unavailable");
    mockLimit.mockResolvedValue({ data: null, error });

    const response = await GET(makeRequest("Bearer test-secret"));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "database unavailable" });
    expect(mockLogError).toHaveBeenCalledWith(error, { action: "cron:email-retry.fetch" });
  });

  it("retries retryable candidates and counts skipped rows and failed retries", async () => {
    const retryableLog = { id: "retryable", status: "failed", template_id: "payment_reminder" };
    const unsupportedLog = { id: "unsupported", status: "failed", template_id: "unknown" };
    const failingLog = { id: "failing", status: "queued", template_id: "application_received" };
    const permanentFailureLog = {
      id: "permanent",
      status: "failed",
      template_id: "payment_reminder",
      error: "Resend 400: invalid recipient",
    };
    const retryFailure = new Error("retry failed");
    mockLimit.mockResolvedValue({ data: [retryableLog, unsupportedLog, failingLog, permanentFailureLog], error: null });
    mockCanRetry.mockImplementation((log: { id: string }) => log.id !== unsupportedLog.id);
    mockExecuteRetry.mockImplementation((log: { id: string }) =>
      log.id === failingLog.id ? Promise.reject(retryFailure) : Promise.resolve(),
    );

    const response = await GET(makeRequest("Bearer test-secret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ retried: 1, skipped: 3 });
    expect(mockOr).toHaveBeenCalledWith(expect.stringContaining("status.eq.queued,created_at.lt."));
    expect(mockOr).toHaveBeenCalledWith(expect.stringContaining("status.eq.failed,created_at.lt."));
    expect(mockOrder).toHaveBeenCalledWith("created_at", { ascending: true });
    expect(mockExecuteRetry).toHaveBeenCalledTimes(2);
    expect(mockExecuteRetry).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: permanentFailureLog.id }),
      expect.anything(),
    );
    expect(mockLogError).toHaveBeenCalledWith(retryFailure, { action: "cron:email-retry" });
  });
});
