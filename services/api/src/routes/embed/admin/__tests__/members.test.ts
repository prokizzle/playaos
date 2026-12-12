import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: (...a: unknown[]) => auth.fn(...a),
}));

const core = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }));
vi.mock("@playa-os/portal-data/members/admin", () => ({
  createMemberForOrg: (...a: unknown[]) => core.create(...a),
  updateMemberForOrg: (...a: unknown[]) => core.update(...a),
  deactivateMemberForOrg: (...a: unknown[]) => core.deactivate(...a),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import { embedAdminMembers } from "../members";

function post(body: unknown) {
  return embedAdminMembers.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}
function patch(id: string, body: unknown) {
  return embedAdminMembers.request(`/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}

const validCreate = { firstName: "A", lastName: "B", email: "a@e.com" };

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

describe("POST / (create member)", () => {
  it("201 with profileId", async () => {
    core.create.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    const res = await post(validCreate);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ profileId: "p1" });
  });
  it("400 on invalid body", async () => {
    const res = await post({ firstName: "A" });
    expect(res.status).toBe(400);
    expect(core.create).not.toHaveBeenCalled();
  });
  it("409 on conflict", async () => {
    core.create.mockResolvedValue({ ok: false, code: "conflict", error: "dup" });
    expect((await post(validCreate)).status).toBe(409);
  });
  it("402 on plan_limit", async () => {
    core.create.mockResolvedValue({ ok: false, code: "plan_limit", error: "full" });
    expect((await post(validCreate)).status).toBe(402);
  });
  it("forwards the DB-resolved actor role to the core (API-01)", async () => {
    core.create.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    await post({ ...validCreate, role: "super_admin" });
    expect(core.create).toHaveBeenCalledWith(expect.objectContaining({ actorRole: "admin", role: "super_admin" }));
  });
  it("403 when the core refuses an admin-conferring role", async () => {
    core.create.mockResolvedValue({ ok: false, code: "forbidden", error: "Only a super_admin can create an admin" });
    expect((await post({ ...validCreate, role: "super_admin" })).status).toBe(403);
  });
  it("403 on admin auth failure", async () => {
    auth.fn.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      error: "Admin access required",
      status: 403,
    });
    expect((await post(validCreate)).status).toBe(403);
  });
});

describe("PATCH /:id", () => {
  it("200 update returns profileId", async () => {
    core.update.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    const res = await patch("p1", { firstName: "X" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: "p1" });
    expect(core.deactivate).not.toHaveBeenCalled();
  });
  it("200 deactivate when status=inactive (routes to deactivate)", async () => {
    core.deactivate.mockResolvedValue({ ok: true, value: { profileId: "p1", status: "inactive" } });
    const res = await patch("p1", { status: "inactive" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: "p1", status: "inactive" });
    expect(core.update).not.toHaveBeenCalled();
  });
  it("forwards actor role on deactivate and maps forbidden to 403 (API-01)", async () => {
    core.deactivate.mockResolvedValue({ ok: false, code: "forbidden", error: "Only a super_admin" });
    const res = await patch("p1", { status: "inactive" });
    expect(res.status).toBe(403);
    expect(core.deactivate).toHaveBeenCalledWith(expect.objectContaining({ actorRole: "admin" }));
  });
  it("404 when core returns not_found", async () => {
    core.update.mockResolvedValue({ ok: false, code: "not_found", error: "missing" });
    expect((await patch("p1", { firstName: "X" })).status).toBe(404);
  });
  it("400 on invalid body (bad status literal)", async () => {
    const res = await patch("p1", { status: "active" });
    expect(res.status).toBe(400);
  });
});
