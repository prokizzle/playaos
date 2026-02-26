import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockExecute = vi.fn();
const mockSendEmail = vi.fn().mockResolvedValue({ success: true, id: "msg-1" });

vi.mock("@/lib/drizzle", () => ({
  db: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/email/templates/broadcast", () => ({
  BroadcastEmail: (props: Record<string, string>) => `broadcast-${props.firstName}`,
}));

const mockLogInfo = vi.fn();
const mockLogWarning = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/token-expiry", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/token-expiry", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", NEXT_PUBLIC_APP_URL: "https://app.wafflecamp.com" };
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

  it("returns zero expiring and skips email when no tokens are expiring", async () => {
    mockExecute.mockResolvedValueOnce([]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, expiring: 0, refreshed: 0, emailsAttempted: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(
      expect.stringContaining("0 token(s)"),
      expect.objectContaining({ action: "cron:token-expiry" }),
    );
  });

  it("sends warning email for token expiring within 7 days", async () => {
    const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    mockExecute.mockResolvedValueOnce([
      {
        user_id: "user-1",
        refresh_token: "rt",
        token_expires_at: futureDate,
        first_name: "Alice",
        email: "alice@test.com",
      },
    ]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.emailsAttempted).toBe(1);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        subject: expect.stringContaining("[Warning]"),
        emailType: "broadcast",
        memberId: "user-1",
      }),
    );
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("1 token(s)"),
      expect.objectContaining({ action: "cron:token-expiry" }),
    );
  });

  it("sends urgent email for already-expired token", async () => {
    const pastDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

    mockExecute.mockResolvedValueOnce([
      {
        user_id: "user-2",
        refresh_token: "rt",
        token_expires_at: pastDate,
        first_name: "Bob",
        email: "bob@test.com",
      },
    ]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.emailsAttempted).toBe(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "bob@test.com",
        subject: expect.stringContaining("[URGENT]"),
      }),
    );
  });

  it("handles DB error gracefully", async () => {
    mockExecute.mockRejectedValueOnce(new Error("DB error"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });
});
