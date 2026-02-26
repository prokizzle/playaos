import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockExecute = vi.fn();
const mockSendEmail = vi.fn().mockResolvedValue({ data: { id: "msg-1" }, error: null });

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
  return new Request("http://localhost/api/cron/webhook-alerts", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/webhook-alerts", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret" };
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

  it("returns zero failures and skips email when no failures exist", async () => {
    // First db.execute: failure aggregation query returns empty
    mockExecute.mockResolvedValueOnce([]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, failures: 0, emailSent: false });
    expect(mockSendEmail).not.toHaveBeenCalled();

    expect(mockLogInfo).toHaveBeenCalledWith(
      expect.stringContaining("0 failures"),
      expect.objectContaining({ action: "cron:webhook-alerts" }),
    );
  });

  it("groups failures by provider and sends admin digest", async () => {
    const now = new Date().toISOString();

    // First db.execute: aggregated failure rows
    mockExecute.mockResolvedValueOnce([
      {
        provider: "givebutter",
        failure_count: 2,
        recent_events: [
          { event_type: "payment", error_message: "Invalid signature", created_at: now },
          { event_type: "ticket", error_message: "Missing field", created_at: now },
        ],
      },
      {
        provider: "resend",
        failure_count: 1,
        recent_events: [{ event_type: "email.bounced", error_message: "Hard bounce", created_at: now }],
      },
    ]);

    // Second db.execute: admin profiles
    mockExecute.mockResolvedValueOnce([{ first_name: "Admin", email: "admin@test.com" }]);

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.failures).toBe(3);
    expect(body.providers).toEqual({ givebutter: 2, resend: 1 });
    expect(body.emailSent).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "admin@test.com",
        emailType: "broadcast",
      }),
    );

    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("3 failures"),
      expect.objectContaining({ action: "cron:webhook-alerts" }),
    );
  });

  it("truncates long provider lists to 5 entries per provider", async () => {
    const now = new Date().toISOString();
    const recentEvents = Array.from({ length: 5 }, (_, i) => ({
      event_type: "payment",
      error_message: `Error ${i}`,
      created_at: now,
    }));

    // Aggregated: 8 failures but only 5 recent_events (SQL LIMIT 5)
    mockExecute.mockResolvedValueOnce([{ provider: "givebutter", failure_count: 8, recent_events: recentEvents }]);

    // Admin profiles
    mockExecute.mockResolvedValueOnce([{ first_name: "Admin", email: "admin@test.com" }]);

    const res = await GET(makeRequest("Bearer test-secret"));
    const body = await res.json();
    expect(body.failures).toBe(8);
    expect(body.providers).toEqual({ givebutter: 8 });
  });

  it("handles DB error gracefully", async () => {
    mockExecute.mockRejectedValueOnce(new Error("DB error"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });
});
