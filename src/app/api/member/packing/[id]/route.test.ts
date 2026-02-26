import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockFrom = vi.fn();

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { PATCH, DELETE } = await import("./route");

function makeRequest(method: string, body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request("http://localhost/api/member/packing/item-1", init) as unknown as NextRequest;
}

function mockAuth(options?: { updateError?: boolean; deleteError?: boolean }) {
  mockFrom.mockImplementation(() => ({
    update: () => ({
      eq: () => ({
        eq: () => ({ error: options?.updateError ? { message: "Update failed" } : null }),
      }),
    }),
    upsert: () => ({ error: null }),
    delete: () => ({
      eq: () => ({
        eq: () => ({ error: options?.deleteError ? { message: "Delete failed" } : null }),
      }),
    }),
  }));

  const supabase = { from: mockFrom };

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: supabase as any,
    error: null,
  });
}

const params = Promise.resolve({ id: "item-1" });

describe("PATCH /api/member/packing/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await PATCH(makeRequest("PATCH", { status: "packed" }), { params });
    expect(res.status).toBe(401);
  });

  it("returns 400 when status is invalid", async () => {
    mockAuth();

    const res = await PATCH(makeRequest("PATCH", { status: "invalid" }), { params });
    expect(res.status).toBe(400);
  });

  it("updates default item status via upsert", async () => {
    mockAuth();

    const res = await PATCH(makeRequest("PATCH", { status: "packed", isCustom: false }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("item-1");
    expect(body.status).toBe("packed");
    expect(mockFrom).toHaveBeenCalledWith("member_packing_items");
  });

  it("updates custom item status", async () => {
    mockAuth();

    const res = await PATCH(makeRequest("PATCH", { status: "have", isCustom: true }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("have");
    expect(mockFrom).toHaveBeenCalledWith("member_custom_packing_items");
  });
});

describe("DELETE /api/member/packing/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await DELETE(makeRequest("DELETE"), { params });
    expect(res.status).toBe(401);
  });

  it("deletes custom item successfully", async () => {
    mockAuth();

    const res = await DELETE(makeRequest("DELETE"), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deleted).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith("member_custom_packing_items");
  });

  it("returns 500 when delete fails", async () => {
    mockAuth({ deleteError: true });

    const res = await DELETE(makeRequest("DELETE"), { params });
    expect(res.status).toBe(500);
  });
});
