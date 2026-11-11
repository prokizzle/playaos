import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure, authSuccess, testUser } from "@/test/api-auth";

import { LEGACY_EVENT_MESSAGE } from "../write-context";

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

  vi.mocked(getAuthenticatedUser).mockResolvedValue(authSuccess(supabase, testUser({ id: "user-1" })));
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

    const res = await PATCH(makeRequest("PATCH", { status: "nope", isCustom: true }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("nope");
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

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("PATCH /api/member/packing/:id – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch coverage: line 21 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 21 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await PATCH(makeRequest("PATCH", { status: "packed" }), { params });
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 43 `if (updateError)` true branch ---
  it("returns 500 when custom item update fails (line 43 if branch)", async () => {
    mockAuth({ updateError: true });

    const res = await PATCH(makeRequest("PATCH", { status: "have", isCustom: true }), { params });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update custom item");
  });

  // --- Branch coverage: line 58 `if (upsertError)` true branch ---
  it("returns 500 when default item upsert fails (line 58 if branch)", async () => {
    mockFrom.mockImplementation(() => ({
      upsert: () => ({ error: { message: "Upsert failed" } }),
    }));
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });

    const res = await PATCH(makeRequest("PATCH", { status: "packed", isCustom: false }), { params });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update item status");
  });
});

describe("DELETE /api/member/packing/:id – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch coverage: line 78 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 78 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await DELETE(makeRequest("DELETE"), { params });
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: lines 96-97 — DELETE generic catch block ---
  it("returns 500 when an unexpected error is thrown in DELETE (lines 96-97 catch block)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected deletion failure");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });

    const res = await DELETE(makeRequest("DELETE"), { params });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete packing item");
  });
});

describe("PATCH /api/member/packing/:id – PATCH catch block", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch coverage: lines 65-66 — PATCH generic catch block ---
  it("returns 500 when an unexpected error is thrown in PATCH (lines 65-66 catch block)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected update failure");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });

    const res = await PATCH(makeRequest("PATCH", { status: "packed", isCustom: true }), { params });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update packing item");
  });
});

describe("bound legacy packing writes", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([
    { profileId: "other" },
    { backend: "playaos" },
    { year: new Date().getFullYear() - 1 },
  ])("preserves pending edits when their context changes: %j", async (change) => {
    mockAuth();
    const writeContext = {
      profileId: "user-1",
      backend: "legacy",
      year: new Date().getFullYear(),
      writeVersion: 1,
      ...change,
    };
    expect((await PATCH(makeRequest("PATCH", { status: "packed", writeContext }), { params })).status).toBe(409);
    expect((await DELETE(makeRequest("DELETE", { writeContext }), { params })).status).toBe(409);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("refuses an eventId under the legacy backend with 400, before any write (playa-0i3qp.11.4.7)", async () => {
    mockAuth();
    const writeContext = {
      profileId: "user-1",
      backend: "legacy",
      year: new Date().getFullYear(),
      eventId: "11111111-1111-4111-8111-111111111111",
      writeVersion: 1,
    };
    for (const res of [
      await PATCH(makeRequest("PATCH", { status: "packed", writeContext }), { params }),
      await DELETE(makeRequest("DELETE", { writeContext }), { params }),
    ]) {
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(LEGACY_EVENT_MESSAGE);
    }
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

it("scopes guarded custom updates and deletes to both owner and captured year", async () => {
  const eq = vi.fn().mockReturnThis();
  const chain = {
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "item-1" }, error: null }),
    eq,
    // biome-ignore lint/suspicious/noThenProperty: PostgREST query mock intentionally implements PromiseLike.
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
  };
  mockFrom.mockReturnValue(chain);
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1" } as never,
    supabase: { from: mockFrom } as never,
    error: null,
  });
  const writeContext = { profileId: "user-1", backend: "legacy", year: new Date().getFullYear(), writeVersion: 1 };
  expect(
    (await PATCH(makeRequest("PATCH", { status: "packed", isCustom: true, writeContext }), { params })).status,
  ).toBe(200);
  expect((await DELETE(makeRequest("DELETE", { writeContext }), { params })).status).toBe(200);
  expect(eq).toHaveBeenCalledWith("user_id", "user-1");
  expect(eq).toHaveBeenCalledWith("year", writeContext.year);
});

it("retains guarded edits when no owned item exists in the captured year", async () => {
  const chain = {
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  mockFrom.mockReturnValue(chain);
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1" } as never,
    supabase: { from: mockFrom } as never,
    error: null,
  });
  const writeContext = { profileId: "user-1", backend: "legacy", year: new Date().getFullYear(), writeVersion: 1 };
  expect(
    (await PATCH(makeRequest("PATCH", { status: "packed", isCustom: true, writeContext }), { params })).status,
  ).toBe(404);
  expect((await DELETE(makeRequest("DELETE", { writeContext }), { params })).status).toBe(404);
});

it("rejects malformed legacy packing delete JSON before querying owned items", async () => {
  vi.clearAllMocks();
  mockAuth();
  const request = new Request("http://localhost/api/member/packing/item-1", {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
    body: "{malformed",
  }) as NextRequest;
  expect((await DELETE(request, { params })).status).toBe(400);
  expect(mockFrom).not.toHaveBeenCalled();
});
