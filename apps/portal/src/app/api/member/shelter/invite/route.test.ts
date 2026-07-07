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

const mockFindFirstShelter = vi.fn();
const mockFindFirstAssignment = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelters: { findFirst: (...args: unknown[]) => mockFindFirstShelter(...args) },
      shelterAssignments: { findFirst: (...args: unknown[]) => mockFindFirstAssignment(...args) },
    },
    select: (...args: unknown[]) => mockSelectChain(...args),
    insert: (...args: unknown[]) => mockInsertChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/shelter/invite", {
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

/**
 * Builds a thenable fluent Drizzle select chain resolving to `data`.
 */
function buildSelectChain(data: unknown) {
  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve(data);
      }
      return () => new Proxy({}, handler);
    },
  };
  return new Proxy({}, handler);
}

describe("POST /api/member/shelter/invite", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(401);
  });

  it("returns 403 if not the shelter owner", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "other-user",
      maxOccupants: 4,
    });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 409 if shelter is at capacity", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "user-1",
      maxOccupants: 2,
    });

    // Occupant rows: 2 existing
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }, { id: "a2" }]));

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
  });

  it("returns 400 for invalid body (missing shelterId)", async () => {
    mockAuth();
    const res = await POST(
      makeRequest({
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid UUID format", async () => {
    mockAuth();
    const res = await POST(
      makeRequest({
        shelterId: "not-a-uuid",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(404);
  });

  it("returns 409 with 'Already invited' when existing status is invited", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "user-1",
      maxOccupants: 4,
    });
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));
    mockFindFirstAssignment.mockResolvedValue({ id: "assign-1", status: "invited" });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Already invited");
  });

  it("returns 409 with 'Already assigned' when existing status is assigned", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "user-1",
      maxOccupants: 4,
    });
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));
    mockFindFirstAssignment.mockResolvedValue({ id: "assign-1", status: "assigned" });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Already assigned to this shelter");
  });

  it("returns 409 when at capacity with null maxOccupants (defaults to 1)", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "user-1",
      maxOccupants: null,
    });
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
  });

  it("invites member successfully", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "user-1",
      maxOccupants: 4,
    });

    // Occupant rows: 1 existing (not at capacity)
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));

    // No existing assignment for invitee
    mockFindFirstAssignment.mockResolvedValue(null);

    const valuesMock = vi.fn().mockResolvedValue(undefined);
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(201);
  });

  it("returns 500 when an unexpected Error is thrown", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValue(new Error("DB connection failed"));

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection failed");
  });

  it("returns 500 with default message when non-Error is thrown", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValue("string error");

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to invite member");
  });

  it("returns 401 when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});
