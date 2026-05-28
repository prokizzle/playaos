import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedAdminRequest: vi.fn() }));
vi.mock("@/lib/applications/transition", () => ({ transitionApplicationForOrg: vi.fn() }));

const { authenticateEmbedAdminRequest } = await import("@playa-os/portal-infra/embed/auth");
const { transitionApplicationForOrg } = await import("@/lib/applications/transition");
const { OPTIONS, PATCH } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedAdminRequest);
const mockTransition = vi.mocked(transitionApplicationForOrg);

const ADMIN = {
  orgId: "org-1",
  profileId: "profile-admin",
  supabaseUserId: "sb-1",
  role: "admin" as const,
  error: null,
} as const;

function makeRequest(body: unknown = { to: "approved" }, headers: Record<string, string> = {}) {
  return new Request("https://app.playaos.app/api/embed/v1/admin/applications/app-1", {
    method: "PATCH",
    headers: { authorization: "Bearer good-jwt", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const PARAMS = { params: Promise.resolve({ id: "app-1" }) };

describe("OPTIONS /api/embed/v1/admin/applications/[id]", () => {
  it("returns 204 with CORS headers", async () => {
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("PATCH");
  });
});

describe("PATCH /api/embed/v1/admin/applications/[id]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(ADMIN);
    mockTransition.mockResolvedValue({ ok: true, value: { applicationId: "app-1", status: "approved" } });
  });

  it("happy path: returns 200 with applicationId + status, scoped to auth.orgId", async () => {
    const res = await PATCH(makeRequest(), PARAMS);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { applicationId: string; status: string };
    expect(body).toEqual({ applicationId: "app-1", status: "approved" });
    expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        applicationId: "app-1",
        to: "approved",
        actorProfileId: "profile-admin",
      }),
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
    const res = await PATCH(makeRequest(), PARAMS);
    expect(res.status).toBe(403);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("missing/invalid token rejected by auth (401)", async () => {
    mockAuth.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      error: "Invalid or expired token",
      status: 401,
    });
    const res = await PATCH(makeRequest(), PARAMS);
    expect(res.status).toBe(401);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("wrong-org / unreachable target: core returns not_found → 404", async () => {
    mockTransition.mockResolvedValue({ ok: false, code: "not_found", error: "Application not found" });
    const res = await PATCH(makeRequest(), PARAMS);
    expect(res.status).toBe(404);
  });

  it("invalid transition: core returns invalid_transition → 400", async () => {
    mockTransition.mockResolvedValue({
      ok: false,
      code: "invalid_transition",
      error: "Invalid application status transition: approved → pending. Allowed: [none]",
    });
    const res = await PATCH(makeRequest({ to: "pending" }), PARAMS);
    expect(res.status).toBe(400);
  });

  it("at capacity: core returns capacity → 409", async () => {
    mockTransition.mockResolvedValue({
      ok: false,
      code: "capacity",
      error: "You've reached your members limit (50 of 50) on the Free plan.",
    });
    const res = await PATCH(makeRequest(), PARAMS);
    expect(res.status).toBe(409);
  });

  it("returns 400 for an unknown status value (Zod rejects)", async () => {
    const res = await PATCH(makeRequest({ to: "not-a-status" }), PARAMS);
    expect(res.status).toBe(400);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON", async () => {
    const req = new Request("https://app.playaos.app/api/embed/v1/admin/applications/app-1", {
      method: "PATCH",
      headers: { authorization: "Bearer good-jwt", "content-type": "application/json" },
      body: "not-json",
    }) as unknown as NextRequest;
    const res = await PATCH(req, PARAMS);
    expect(res.status).toBe(400);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("includes CORS headers on success and error", async () => {
    const ok = await PATCH(makeRequest(), PARAMS);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe("*");
    mockTransition.mockResolvedValue({ ok: false, code: "internal", error: "boom" });
    const err = await PATCH(makeRequest(), PARAMS);
    expect(err.status).toBe(500);
    expect(err.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
