import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  interviewSelect: vi.fn(),
  interviewLt: vi.fn(),
  interviewEq: vi.fn(),
  interviewUpdate: vi.fn(),
  applicationsSelect: vi.fn(),
  applicationsEq: vi.fn(),
  applicationsIn: vi.fn(),
  applicationsUpdate: vi.fn(),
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
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
  })),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/stale-bookings", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/stale-bookings", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret" };
    mocks.interviewSelect.mockResolvedValue({ data: [], error: null });
    mocks.interviewLt.mockReturnValue({ select: mocks.interviewSelect });
    mocks.interviewEq.mockReturnValue({ lt: mocks.interviewLt });
    mocks.interviewUpdate.mockReturnValue({ eq: mocks.interviewEq });

    mocks.applicationsSelect.mockResolvedValue({ data: [], error: null });
    mocks.applicationsEq.mockReturnValue({ select: mocks.applicationsSelect });
    mocks.applicationsIn.mockReturnValue({ eq: mocks.applicationsEq });
    mocks.applicationsUpdate.mockReturnValue({ in: mocks.applicationsIn });

    mocks.from.mockImplementation((table: string) => {
      if (table === "interview_bookings") return { update: mocks.interviewUpdate };
      if (table === "applications") return { update: mocks.applicationsUpdate };
      throw new Error(`unexpected table ${table}`);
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

  it("returns zero counts when no confirmed stale bookings exist", async () => {
    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, expired: 0, reverted: 0 });
    expect(mocks.from).toHaveBeenCalledWith("interview_bookings");
    expect(mocks.interviewUpdate).toHaveBeenCalledWith({ status: "expired" });
    expect(mocks.interviewEq).toHaveBeenCalledWith("status", "confirmed");
    expect(mocks.interviewLt).toHaveBeenCalledWith("ends_at", expect.any(String));
    expect(mocks.applicationsUpdate).not.toHaveBeenCalled();
  });

  it("expires stale bookings and reverts scheduled applications", async () => {
    mocks.interviewSelect.mockResolvedValue({
      data: [
        { id: "booking-1", application_id: "app-1" },
        { id: "booking-2", application_id: "app-2" },
      ],
      error: null,
    });
    mocks.applicationsSelect.mockResolvedValue({ data: [{ id: "app-1" }], error: null });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true, expired: 2, reverted: 1 });
    expect(mocks.applicationsUpdate).toHaveBeenCalledWith({ status: "invite_sent" });
    expect(mocks.applicationsIn).toHaveBeenCalledWith("id", ["app-1", "app-2"]);
    expect(mocks.applicationsEq).toHaveBeenCalledWith("status", "interview_scheduled");
    expect(mocks.logInfo).toHaveBeenCalledWith("Stale bookings cron: 2 expired, 1 applications reverted", {
      action: "cron:stale-bookings",
    });
  });

  it("returns 500 when expiring stale bookings fails", async () => {
    mocks.interviewSelect.mockResolvedValue({ data: null, error: new Error("expire failed") });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "expire failed" });
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(Error), { action: "cron:stale-bookings" });
  });

  it("returns 500 when reverting applications fails", async () => {
    mocks.interviewSelect.mockResolvedValue({ data: [{ id: "booking-1", application_id: "app-1" }], error: null });
    mocks.applicationsSelect.mockResolvedValue({ data: null, error: new Error("revert failed") });

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "revert failed" });
  });
});
