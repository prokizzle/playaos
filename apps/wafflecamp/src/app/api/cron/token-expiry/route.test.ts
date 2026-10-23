import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  refreshAccessToken: vi.fn(),
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
  tokenSelectResult: vi.fn(),
  updateEq: vi.fn(),
  update: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: mocks.sendEmail,
}));

vi.mock("@/lib/email/templates/broadcast", () => ({
  BroadcastEmail: (props: Record<string, string>) => `broadcast-${props.firstName}`,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mocks.logError,
  logInfo: mocks.logInfo,
  logWarning: mocks.logWarning,
}));

vi.mock("@/lib/google/config", () => ({
  refreshAccessToken: mocks.refreshAccessToken,
  getGoogleOAuthClientId: vi.fn(),
  getGoogleOAuthClientSecret: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mocks.from,
    rpc: vi.fn(() => Promise.resolve({ data: [], error: null })),
  })),
}));

const { GoogleAuthError } = await import("@/lib/google/errors");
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
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", NEXT_PUBLIC_APP_URL: "https://wafflecamp.com" };
    mocks.sendEmail.mockResolvedValue({ success: true, id: "msg-1" });
    mocks.refreshAccessToken.mockResolvedValue({
      access_token: "fresh-access",
      expires_in: 3600,
      token_type: "Bearer",
    });
    mocks.tokenSelectResult.mockResolvedValue({ data: [], error: null });
    mocks.updateEq.mockResolvedValue({ error: null });
    mocks.update.mockReturnValue({ eq: mocks.updateEq });
    mocks.from.mockReturnValue({
      select: vi.fn(() => ({
        lte: vi.fn(() => ({
          not: mocks.tokenSelectResult,
        })),
      })),
      update: mocks.update,
    });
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

  it("runs successfully when there are no expiring tokens", async () => {
    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, expiring: 0, refreshed: 0, emailsAttempted: 0 });
    expect(mocks.from).toHaveBeenCalledWith("admin_google_tokens");
    expect(mocks.logInfo).toHaveBeenCalledWith(
      "Token expiry check: 0 token(s) expiring within 7 days",
      expect.objectContaining({ action: "cron:token-expiry" }),
    );
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("proactively refreshes tokens expiring within 48 hours and skips email", async () => {
    mocks.tokenSelectResult.mockResolvedValue({
      data: [
        {
          user_id: "user-1",
          refresh_token: "refresh-1",
          token_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          profiles: { first_name: "Ada", email: "ada@example.com" },
        },
      ],
      error: null,
    });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      success: true,
      expiring: 1,
      refreshed: 1,
      emailsAttempted: 0,
      failed: 0,
    });
    expect(mocks.refreshAccessToken).toHaveBeenCalledWith("refresh-1");
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ access_token: "fresh-access" }));
    expect(mocks.updateEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("emails admins whose tokens expire soon but are outside the proactive refresh window", async () => {
    mocks.tokenSelectResult.mockResolvedValue({
      data: [
        {
          user_id: "user-2",
          refresh_token: "refresh-2",
          token_expires_at: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
          profiles: { first_name: null, email: "admin@example.com" },
        },
      ],
      error: null,
    });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ expiring: 1, refreshed: 0, emailsAttempted: 1, failed: 0 });
    expect(mocks.refreshAccessToken).not.toHaveBeenCalled();
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "admin@example.com",
        subject: "[Warning] Google Calendar token expiring soon",
        memberId: "user-2",
      }),
    );
  });

  it("sends urgent email when proactive refresh fails with invalid_grant", async () => {
    mocks.tokenSelectResult.mockResolvedValue({
      data: [
        {
          user_id: "user-3",
          refresh_token: "revoked",
          token_expires_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          profiles: { first_name: "Grace", email: "grace@example.com" },
        },
      ],
      error: null,
    });
    mocks.refreshAccessToken.mockRejectedValue(new GoogleAuthError("revoked", "INVALID_GRANT"));

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ expiring: 1, refreshed: 0, emailsAttempted: 1, failed: 0 });
    expect(mocks.logWarning).toHaveBeenCalledWith(
      "Proactive refresh failed for grace@example.com: invalid_grant",
      expect.objectContaining({ action: "cron:token-expiry.refresh" }),
    );
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "[URGENT] Google Calendar token expired" }),
    );
  });

  it("logs per-row email failures and returns failed count", async () => {
    mocks.tokenSelectResult.mockResolvedValue({
      data: [
        {
          user_id: "user-4",
          refresh_token: "",
          token_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          profiles: { first_name: "Lin", email: "lin@example.com" },
        },
      ],
      error: null,
    });
    mocks.sendEmail.mockRejectedValue(new Error("email failed"));

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ expiring: 1, emailsAttempted: 1, failed: 1 });
    expect(mocks.logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "cron:token-expiry.process" }),
    );
  });

  it("returns 500 when token lookup fails", async () => {
    mocks.tokenSelectResult.mockResolvedValue({ data: null, error: new Error("lookup failed") });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Internal server error" });
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(Error), { action: "cron:token-expiry" });
  });
});
