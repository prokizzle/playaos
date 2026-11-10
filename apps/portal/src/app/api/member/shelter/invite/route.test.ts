import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const mockCall = vi.fn();
vi.mock("@playa-os/portal-data/shelters/membership", () => ({
  inviteToShelter: (...a: unknown[]) => mockCall(...a),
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
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1", role: "member", orgId: "org-1", email: "m@example.com" } as any,
    error: null,
  });
}

const VALID = {
  shelterId: "00000000-0000-4000-8000-000000000001",
  inviteeUserId: "00000000-0000-4000-8000-000000000002",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockCall.mockResolvedValue({ ok: true, value: { id: "a1" } });
});

describe("POST invite", () => {
  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized", status: 401 });
    expect((await POST(makeRequest(VALID))).status).toBe(401);
  });

  it("returns 400 for an invalid body", async () => {
    mockAuth();
    expect((await POST(makeRequest({}))).status).toBe(400);
  });

  it("delegates and returns 201 on success", async () => {
    mockAuth();
    const res = await POST(makeRequest(VALID));
    expect(res.status).toBe(201);
    expect(mockCall).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", ownerUserId: "user-1" }));
  });

  it("maps not_found to 404", async () => {
    mockAuth();
    mockCall.mockResolvedValue({ ok: false, code: "not_found", error: "X" });
    expect((await POST(makeRequest(VALID))).status).toBe(404);
  });

  it("maps forbidden to 403", async () => {
    mockAuth();
    mockCall.mockResolvedValue({ ok: false, code: "forbidden", error: "Only the shelter owner can send invitations" });
    expect((await POST(makeRequest(VALID))).status).toBe(403);
  });

  it("maps conflict to 409", async () => {
    mockAuth();
    mockCall.mockResolvedValue({ ok: false, code: "conflict", error: "Already invited" });
    expect((await POST(makeRequest(VALID))).status).toBe(409);
  });

  it("returns 500 when the helper throws", async () => {
    mockAuth();
    mockCall.mockRejectedValue(new Error("boom"));
    expect((await POST(makeRequest(VALID))).status).toBe(500);
  });
});
