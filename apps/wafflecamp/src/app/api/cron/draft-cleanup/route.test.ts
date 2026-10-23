import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  select: vi.fn(),
  lt: vi.fn(),
  eq: vi.fn(),
  delete: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mocks.logError,
  logWarning: vi.fn(),
  logInfo: mocks.logInfo,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mocks.from,
  })),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/draft-cleanup", { headers }) as unknown as NextRequest;
}

function _buildDeleteChain(result: { data: unknown; error: unknown }) {
  const select = vi.fn().mockResolvedValue(result);
  const lt = vi.fn(() => ({ select }));
  const eq = vi.fn(() => ({ lt }));
  const del = vi.fn(() => ({ eq }));
  return { delete: del };
}

describe("GET /api/cron/draft-cleanup", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret" };
    mocks.select.mockResolvedValue({ data: [], error: null });
    mocks.lt.mockReturnValue({ select: mocks.select });
    mocks.eq.mockReturnValue({ lt: mocks.lt });
    mocks.delete.mockReturnValue({ eq: mocks.eq });
    mocks.from.mockReturnValue({ delete: mocks.delete });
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

  it("deletes stale drafts older than the cutoff and returns deleted count", async () => {
    mocks.select.mockResolvedValue({
      data: [
        { id: "app-1", user_id: "user-1" },
        { id: "app-2", user_id: "user-2" },
      ],
      error: null,
    });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, deleted: 2 });
    expect(mocks.from).toHaveBeenCalledWith("applications");
    expect(mocks.delete).toHaveBeenCalled();
    expect(mocks.eq).toHaveBeenCalledWith("status", "draft");
    expect(mocks.lt).toHaveBeenCalledWith("updated_at", expect.any(String));
    expect(mocks.select).toHaveBeenCalledWith("id, user_id");
    expect(mocks.logInfo).toHaveBeenCalledWith(
      "Draft cleanup: deleting 2 stale drafts",
      expect.objectContaining({ action: "cron:draft-cleanup" }),
    );
  });

  it("does not log deletion details when no stale drafts exist", async () => {
    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, deleted: 0 });
    expect(mocks.logInfo).not.toHaveBeenCalled();
  });

  it("returns 500 when draft cleanup delete fails", async () => {
    mocks.select.mockResolvedValue({ data: null, error: new Error("delete failed") });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "delete failed" });
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(Error), { action: "cron:draft-cleanup" });
  });
});
