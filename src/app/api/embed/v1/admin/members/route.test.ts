import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedAdminRequest: vi.fn() }));
vi.mock("@/lib/members/admin", () => ({ createMemberForOrg: vi.fn() }));

const { authenticateEmbedAdminRequest } = await import("@playa-os/portal-infra/embed/auth");
const { createMemberForOrg } = await import("@/lib/members/admin");
const { OPTIONS, POST } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedAdminRequest);
const mockCreate = vi.mocked(createMemberForOrg);

const ADMIN = {
  orgId: "org-1",
  profileId: "profile-admin",
  supabaseUserId: "sb-1",
  role: "admin" as const,
  error: null,
} as const;

const VALID_BODY = { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" };

function makeRequest(body: unknown = VALID_BODY, headers: Record<string, string> = {}) {
  return new Request("https://app.playaos.app/api/embed/v1/admin/members", {
    method: "POST",
    headers: { authorization: "Bearer good-jwt", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

describe("OPTIONS /api/embed/v1/admin/members", () => {
  it("returns 204 with CORS headers", async () => {
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});

describe("POST /api/embed/v1/admin/members", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(ADMIN);
    mockCreate.mockResolvedValue({ ok: true, value: { profileId: "profile-new" } });
  });

  it("happy path: returns 201 with profileId, scoped to auth.orgId", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    const body = (await res.json()) as { profileId: string };
    expect(body).toEqual({ profileId: "profile-new" });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", actorProfileId: "profile-admin", email: "ada@example.com" }),
    );
  });

  it("forbidden: non-admin role rejected by auth (403)", async () => {
    mockAuth.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      error: "Admin access required",
      status: 403,
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("missing token rejected by auth (401)", async () => {
    mockAuth.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      error: "Authorization header is required",
      status: 401,
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns 409 on conflict (duplicate email)", async () => {
    mockCreate.mockResolvedValue({ ok: false, code: "conflict", error: "A user with this email already exists" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
  });

  it("returns 402 when plan limit is hit", async () => {
    mockCreate.mockResolvedValue({ ok: false, code: "plan_limit", error: "Member limit reached" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(402);
  });

  it("returns 400 when validation fails (missing email)", async () => {
    const { email: _email, ...withoutEmail } = VALID_BODY;
    const res = await POST(makeRequest(withoutEmail));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON", async () => {
    const req = new Request("https://app.playaos.app/api/embed/v1/admin/members", {
      method: "POST",
      headers: { authorization: "Bearer good-jwt", "content-type": "application/json" },
      body: "not-json",
    }) as unknown as NextRequest;
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("includes CORS headers on error", async () => {
    mockCreate.mockResolvedValue({ ok: false, code: "internal", error: "boom" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
