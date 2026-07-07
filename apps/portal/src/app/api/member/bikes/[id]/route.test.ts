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

const mockUpdateChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { DELETE } = await import("./route");

function makeDeleteRequest(): NextRequest {
  return new Request("http://localhost/api/member/bikes/rental-1", {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const params = Promise.resolve({ id: "rental-1" });

function mockMemberAuth() {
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
}

describe("DELETE /api/member/bikes/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(401);
  });

  it("cancels reservation successfully", async () => {
    mockMemberAuth();
    // dbAdmin.update().set().where().returning() => [{ id: "rental-1" }]
    const returningMock = vi.fn().mockResolvedValue([{ id: "rental-1" }]);
    const whereMock = vi.fn(() => ({ returning: returningMock }));
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cancelled).toBe(true);
  });

  it("returns 500 when update fails", async () => {
    mockMemberAuth();
    // dbAdmin.update().set().where().returning() throws
    const returningMock = vi.fn().mockRejectedValue(new Error("Update failed"));
    const whereMock = vi.fn(() => ({ returning: returningMock }));
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(500);
  });
});
