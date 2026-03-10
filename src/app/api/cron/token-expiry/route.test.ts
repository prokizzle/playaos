import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockExecute = vi.fn();
const mockRefreshAccessToken = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

vi.mock("@/lib/google/config", () => ({
  refreshAccessToken: (...args: unknown[]) => mockRefreshAccessToken(...args),
}));

vi.mock("@/lib/google/errors", () => ({
  GoogleAuthError: class GoogleAuthError extends Error {
    code: string;
    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  },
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
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", NEXT_PUBLIC_APP_URL: "https://app.example.com" };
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

  it("returns zero expiring when no tokens are expiring", async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, expiring: 0, refreshed: 0 });
    expect(mockRefreshAccessToken).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(
      expect.stringContaining("0 token(s)"),
      expect.objectContaining({ action: "cron:token-expiry" }),
    );
  });

  it("proactively refreshes token expiring within 48h", async () => {
    // Token expires in 24h — within the 48h proactive refresh window
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    mockExecute
      // First call: SELECT expiring tokens
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: "user-1",
            refresh_token: "rt",
            token_expires_at: futureDate,
            first_name: "Alice",
            email: "alice@test.com",
          },
        ],
      })
      // Second call: UPDATE token after refresh
      .mockResolvedValueOnce({ rows: [] });

    mockRefreshAccessToken.mockResolvedValueOnce({
      access_token: "new-at",
      expires_in: 3600,
      refresh_token: "new-rt",
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.refreshed).toBe(1);
    expect(mockRefreshAccessToken).toHaveBeenCalledWith("rt");
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("1 token(s)"),
      expect.objectContaining({ action: "cron:token-expiry" }),
    );
  });

  it("attempts refresh for already-expired token", async () => {
    const pastDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

    mockExecute
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: "user-2",
            refresh_token: "rt",
            token_expires_at: pastDate,
            first_name: "Bob",
            email: "bob@test.com",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    mockRefreshAccessToken.mockResolvedValueOnce({
      access_token: "new-at",
      expires_in: 3600,
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.refreshed).toBe(1);
    expect(mockRefreshAccessToken).toHaveBeenCalledWith("rt");
  });

  it("skips refresh when token is outside proactive window (3-7 days out)", async () => {
    // Token expires in 5 days — within 7-day query window but outside 48h proactive window
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

    mockExecute.mockResolvedValueOnce({
      rows: [
        {
          user_id: "user-3",
          refresh_token: "rt",
          token_expires_at: futureDate,
          first_name: "Charlie",
          email: "charlie@test.com",
        },
      ],
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.refreshed).toBe(0);
    expect(mockRefreshAccessToken).not.toHaveBeenCalled();
  });

  it("skips refresh when refresh_token is empty/whitespace", async () => {
    const futureDate = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();

    mockExecute.mockResolvedValueOnce({
      rows: [
        {
          user_id: "user-4",
          refresh_token: "   ",
          token_expires_at: futureDate,
          first_name: "Dave",
          email: "dave@test.com",
        },
      ],
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.refreshed).toBe(0);
    expect(mockRefreshAccessToken).not.toHaveBeenCalled();
  });

  it("handles GoogleAuthError with INVALID_GRANT during refresh", async () => {
    const futureDate = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    const { GoogleAuthError } = await import("@/lib/google/errors");

    mockExecute.mockResolvedValueOnce({
      rows: [
        {
          user_id: "user-5",
          refresh_token: "expired-rt",
          token_expires_at: futureDate,
          first_name: "Eve",
          email: "eve@test.com",
        },
      ],
    });

    mockRefreshAccessToken.mockRejectedValueOnce(new GoogleAuthError("invalid_grant", "INVALID_GRANT"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.refreshed).toBe(0);
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("invalid_grant"),
      expect.objectContaining({ extra: expect.objectContaining({ code: "INVALID_GRANT" }) }),
    );
  });

  it("handles non-GoogleAuthError during refresh", async () => {
    const futureDate = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();

    mockExecute.mockResolvedValueOnce({
      rows: [
        {
          user_id: "user-6",
          refresh_token: "bad-rt",
          token_expires_at: futureDate,
          first_name: "Frank",
          email: "frank@test.com",
        },
      ],
    });

    mockRefreshAccessToken.mockRejectedValueOnce(new Error("Network timeout"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.expiring).toBe(1);
    expect(body.refreshed).toBe(0);
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("unknown"),
      expect.objectContaining({ extra: expect.objectContaining({ code: "REFRESH_FAILED" }) }),
    );
  });

  it("refreshes token without new refresh_token in response", async () => {
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    mockExecute
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: "user-7",
            refresh_token: "rt",
            token_expires_at: futureDate,
            first_name: "Grace",
            email: "grace@test.com",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    // Response has no refresh_token field (undefined)
    mockRefreshAccessToken.mockResolvedValueOnce({
      access_token: "new-at",
      expires_in: 3600,
    });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.refreshed).toBe(1);
  });

  it("handles DB error gracefully", async () => {
    mockExecute.mockRejectedValueOnce(new Error("DB error"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
  });

  it("returns 500 when CRON_SECRET is undefined", async () => {
    // biome-ignore lint/performance/noDelete: testing undefined env var
    delete process.env.CRON_SECRET;
    const res = await GET(makeRequest("Bearer anything"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Server misconfigured");
  });
});
