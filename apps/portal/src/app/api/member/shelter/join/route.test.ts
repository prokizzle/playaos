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
  return new Request("http://localhost/api/member/shelter/join", {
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

describe("POST /api/member/shelter/join", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing shelterId", async () => {
    mockAuth();
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 409 if shelter is at capacity", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({ id: "shelter-1", maxOccupants: 2 });

    // 2 existing occupants = at capacity
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }, { id: "a2" }]));

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("returns 409 if already assigned", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({ id: "shelter-1", maxOccupants: 4 });

    // 1 existing occupant (not at capacity)
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));

    // Already has an assignment
    mockFindFirstAssignment.mockResolvedValue({ id: "existing-assignment" });

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("joins shelter successfully", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({ id: "shelter-1", maxOccupants: 4 });

    // 1 existing occupant (not at capacity)
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));

    // No existing assignment
    mockFindFirstAssignment.mockResolvedValue(null);

    const valuesMock = vi.fn().mockResolvedValue(undefined);
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(201);
  });

  it("returns 500 with Error message on unexpected Error", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValue(new Error("DB connection failed"));

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection failed");
  });

  it("returns 500 with fallback message when non-Error is thrown", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValue("unexpected string");

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to join shelter");
  });

  it("uses maxOccupants fallback of 1 when null", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({ id: "shelter-1", maxOccupants: null });

    // 1 existing occupant = at capacity (maxOccupants defaults to 1)
    mockSelectChain.mockReturnValue(buildSelectChain([{ id: "a1" }]));

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Shelter is at capacity");
  });
});
