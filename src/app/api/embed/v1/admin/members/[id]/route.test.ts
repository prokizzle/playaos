import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedAdminRequest: vi.fn() }));
vi.mock("@/lib/members/admin", () => ({ updateMemberForOrg: vi.fn(), deactivateMemberForOrg: vi.fn() }));

const { authenticateEmbedAdminRequest } = await import("@playa-os/portal-infra/embed/auth");
const { updateMemberForOrg, deactivateMemberForOrg } = await import("@/lib/members/admin");
const { OPTIONS, PATCH } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedAdminRequest);
const mockUpdate = vi.mocked(updateMemberForOrg);
const mockDeactivate = vi.mocked(deactivateMemberForOrg);

const ADMIN = {
  orgId: "org-1",
  profileId: "profile-admin",
  supabaseUserId: "sb-1",
  role: "admin" as const,
  error: null,
} as const;

function makeRequest(body: unknown = { firstName: "Grace" }, headers: Record<string, string> = {}) {
  return new Request("https://app.playaos.app/api/embed/v1/admin/members/member-1", {
    method: "PATCH",
    headers: { authorization: "Bearer good-jwt", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const PARAMS = { params: Promise.resolve({ id: "member-1" }) };

describe("OPTIONS /api/embed/v1/admin/members/[id]", () => {
  it("returns 204 with CORS headers", async () => {
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("PATCH");
  });
});

describe("PATCH /api/embed/v1/admin/members/[id]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(ADMIN);
    mockUpdate.mockResolvedValue({ ok: true, value: { profileId: "member-1" } });
    mockDeactivate.mockResolvedValue({ ok: true, value: { profileId: "member-1", status: "inactive" } });
  });

  it("happy path (partial update): 200, scoped to auth.orgId, deactivate not called", async () => {
    const res = await PATCH(makeRequest({ firstName: "Grace", phone: "5551112222" }), PARAMS);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { profileId: string };
    expect(body).toEqual({ profileId: "member-1" });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "member-1", firstName: "Grace", phone: "5551112222" }),
    );
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it("happy path (deactivate via status:inactive): 200 with status inactive, update not called", async () => {
    const res = await PATCH(makeRequest({ status: "inactive" }), PARAMS);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { profileId: string; status: string };
    expect(body).toEqual({ profileId: "member-1", status: "inactive" });
    expect(mockDeactivate).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "member-1", actorProfileId: "profile-admin" }),
    );
    expect(mockUpdate).not.toHaveBeenCalled();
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
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it("wrong-org / unreachable target on update → 404", async () => {
    mockUpdate.mockResolvedValue({ ok: false, code: "not_found", error: "Member not found" });
    const res = await PATCH(makeRequest({ firstName: "Grace" }), PARAMS);
    expect(res.status).toBe(404);
  });

  it("wrong-org / unreachable target on deactivate → 404", async () => {
    mockDeactivate.mockResolvedValue({ ok: false, code: "not_found", error: "Member not found" });
    const res = await PATCH(makeRequest({ status: "inactive" }), PARAMS);
    expect(res.status).toBe(404);
  });

  it("invalid deactivate transition → 400", async () => {
    mockDeactivate.mockResolvedValue({
      ok: false,
      code: "validation",
      error: "Invalid profile status transition: rejected → inactive. Allowed: [none]",
    });
    const res = await PATCH(makeRequest({ status: "inactive" }), PARAMS);
    expect(res.status).toBe(400);
  });

  it("rejects a disallowed status value (only inactive allowed) → 400 Zod", async () => {
    const res = await PATCH(makeRequest({ status: "active" }), PARAMS);
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON", async () => {
    const req = new Request("https://app.playaos.app/api/embed/v1/admin/members/member-1", {
      method: "PATCH",
      headers: { authorization: "Bearer good-jwt", "content-type": "application/json" },
      body: "not-json",
    }) as unknown as NextRequest;
    const res = await PATCH(req, PARAMS);
    expect(res.status).toBe(400);
  });

  it("includes CORS headers on error", async () => {
    mockUpdate.mockResolvedValue({ ok: false, code: "internal", error: "boom" });
    const res = await PATCH(makeRequest({ firstName: "Grace" }), PARAMS);
    expect(res.status).toBe(500);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
