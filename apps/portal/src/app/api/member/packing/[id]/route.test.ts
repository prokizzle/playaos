import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

vi.mock("@playa-os/portal-infra/api/auth", () => ({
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
  addBreadcrumb: vi.fn(),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: vi.fn().mockResolvedValue(2026),
}));

const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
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
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });

  if (options?.updateError) {
    const whereMock = vi.fn().mockRejectedValue(new Error("Update failed"));
    const onConflictMock = vi.fn(() => ({ where: whereMock }));
    const valuesMock = vi.fn(() => ({ onConflictDoUpdate: onConflictMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const whereMock2 = vi.fn().mockRejectedValue(new Error("Update failed"));
    const setMock = vi.fn(() => ({ where: whereMock2 }));
    mockUpdateChain.mockReturnValue({ set: setMock });
  } else {
    // Default: successful upsert (for default items)
    const whereMock = vi.fn().mockResolvedValue(undefined);
    const onConflictMock = vi.fn(() => ({ where: whereMock }));
    const valuesMock = vi.fn(() => ({ onConflictDoUpdate: onConflictMock, returning: vi.fn().mockResolvedValue([]) }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    // Default: successful update (for custom items)
    const whereMock2 = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock2 }));
    mockUpdateChain.mockReturnValue({ set: setMock });
  }

  if (options?.deleteError) {
    const whereMock = vi.fn().mockRejectedValue(new Error("Delete failed"));
    mockDeleteChain.mockReturnValue({ where: whereMock });
  } else {
    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });
  }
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
    // For non-custom items, insert (upsert) is used
    expect(mockInsertChain).toHaveBeenCalled();
  });

  it("updates custom item status", async () => {
    mockAuth();

    const res = await PATCH(makeRequest("PATCH", { status: "have", isCustom: true }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("have");
    // For custom items, update is used
    expect(mockUpdateChain).toHaveBeenCalled();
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
    expect(mockDeleteChain).toHaveBeenCalled();
  });

  it("returns 500 when delete fails", async () => {
    mockAuth({ deleteError: true });

    const res = await DELETE(makeRequest("DELETE"), { params });
    expect(res.status).toBe(500);
  });
});
