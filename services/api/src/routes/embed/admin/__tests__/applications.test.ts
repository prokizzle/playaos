import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: (...a: unknown[]) => auth.fn(...a),
}));

const core = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: (...a: unknown[]) => core.fn(...a),
}));

vi.mock("@playa-os/db/client", () => ({ db: {} }));

import { embedAdminApplications } from "../applications";

function patch(id: string, body: unknown) {
  return embedAdminApplications.request(`/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    supabaseUserId: "s-1",
    role: "admin",
    error: null,
  });
});

describe("PATCH /:id (admin transition)", () => {
  it("200 on successful transition", async () => {
    core.fn.mockResolvedValue({ ok: true, value: { applicationId: "app-1", status: "approved" } });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ applicationId: "app-1", status: "approved" });
  });

  it("404 when core returns not_found", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "not_found", error: "Application not found" });
    const res = await patch("missing", { to: "approved" });
    expect(res.status).toBe(404);
  });

  it("400 when core returns invalid_transition", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "invalid_transition", error: "bad" });
    const res = await patch("app-1", { to: "invite_sent" });
    expect(res.status).toBe(400);
  });

  it("409 when core returns capacity", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "capacity", error: "full" });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(409);
  });

  it("400 on invalid body (bad status enum)", async () => {
    const res = await patch("app-1", { to: "not_a_status" });
    expect(res.status).toBe(400);
    expect(core.fn).not.toHaveBeenCalled();
  });

  it("403 when the admin auth fails", async () => {
    auth.fn.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      error: "Admin access required",
      status: 403,
    });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(403);
  });
});
