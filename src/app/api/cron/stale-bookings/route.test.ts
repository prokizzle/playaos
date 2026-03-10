import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockTxExecute = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    transaction: (fn: (tx: { execute: typeof mockTxExecute }) => Promise<unknown>) => mockTransaction(fn),
  },
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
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

    // Default: run the transaction callback with the mock tx
    mockTransaction.mockImplementation(async (fn) => fn({ execute: mockTxExecute }));
  });

  it("returns 500 when CRON_SECRET is not configured", async () => {
    process.env.CRON_SECRET = "";
    const res = await GET(makeRequest("Bearer anything"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Server misconfigured");
  });

  it("returns 401 when authorization header is wrong", async () => {
    const res = await GET(makeRequest("Bearer wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when no authorization header is provided", async () => {
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns success with zero counts when no stale bookings exist", async () => {
    // First tx.execute returns no expired bookings
    mockTxExecute.mockResolvedValueOnce({ rows: [] });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, expired: 0, reverted: 0 });
  });

  it("expires stale bookings and reverts application statuses", async () => {
    // First tx.execute: expire bookings → returns expired rows
    mockTxExecute.mockResolvedValueOnce({
      rows: [
        { id: "booking-1", application_id: "app-1" },
        { id: "booking-2", application_id: "app-2" },
      ],
    });
    // Second tx.execute: revert applications → returns reverted rows
    mockTxExecute.mockResolvedValueOnce({ rows: [{ id: "app-1" }] });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, expired: 2, reverted: 1 });
  });

  it("handles transaction error gracefully", async () => {
    mockTransaction.mockRejectedValueOnce(new Error("DB error"));

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB error");
  });
});
