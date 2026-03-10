import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockExecute = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

const mockLogInfo = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/draft-cleanup", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/draft-cleanup", () => {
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

  it("returns zero deleted when no stale drafts exist", async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, deleted: 0 });
  });

  it("deletes stale drafts and logs audit trail", async () => {
    const deletedRows = [
      { id: "draft-1", user_id: "user-1" },
      { id: "draft-2", user_id: "user-2" },
    ];

    mockExecute.mockResolvedValueOnce({ rows: deletedRows });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, deleted: 2 });

    expect(mockLogInfo).toHaveBeenCalledWith(
      "Draft cleanup: deleting 2 stale drafts",
      expect.objectContaining({
        action: "cron:draft-cleanup",
        extra: { draftIds: ["draft-1", "draft-2"], userIds: ["user-1", "user-2"] },
      }),
    );
  });

  it("handles DB error gracefully", async () => {
    mockExecute.mockRejectedValueOnce(new Error("DB error"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB error");
  });
});
