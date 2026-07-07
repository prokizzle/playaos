import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

const mockFindFirstAssignment = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelterAssignments: { findFirst: (...args: unknown[]) => mockFindFirstAssignment(...args) },
    },
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/shelter/respond", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth() {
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

describe("POST /api/member/shelter/respond", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if invitation not found", async () => {
    mockAuth();
    mockFindFirstAssignment.mockResolvedValue(null);

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(404);
  });

  it("returns 400 if assignment is not an invitation", async () => {
    mockAuth();
    mockFindFirstAssignment.mockResolvedValue({ id: "assign-1", status: "confirmed", userId: "user-1" });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(400);
  });

  it("accepts invitation successfully", async () => {
    mockAuth();
    mockFindFirstAssignment.mockResolvedValue({ id: "assign-1", status: "invited", userId: "user-1" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(200);
    expect(mockUpdateChain).toHaveBeenCalled();
  });

  it("declines invitation by deleting assignment", async () => {
    mockAuth();
    mockFindFirstAssignment.mockResolvedValue({ id: "assign-1", status: "invited", userId: "user-1" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: false }));
    expect(res.status).toBe(200);
    expect(mockDeleteChain).toHaveBeenCalled();
  });

  it("returns 400 for missing accept field", async () => {
    mockAuth();

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(400);
  });

  it("returns 500 with Error message on unexpected Error", async () => {
    mockAuth();
    mockFindFirstAssignment.mockRejectedValue(new Error("DB failure"));

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB failure");
  });

  it("returns 500 with fallback message when non-Error is thrown", async () => {
    mockAuth();
    mockFindFirstAssignment.mockRejectedValue("unexpected string");

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to respond to invitation");
  });
});
