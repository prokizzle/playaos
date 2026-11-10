import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedRequest: (...a: unknown[]) => auth.fn(...a),
}));

const core = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-data/members/self-update", () => ({
  updateMemberSelf: (...a: unknown[]) => core.fn(...a),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import { embedMembers } from "../members";

function put(path: string, body: unknown) {
  return embedMembers.request(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json", authorization: "Bearer t", "x-camp-key": "k" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
  core.fn.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
});

describe("PUT /self (member self-update)", () => {
  it("200 on successful update", async () => {
    core.fn.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    const res = await put("/self", { bio: "hi" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: "p1" });
  });

  it("400 on empty body (core rejects zero fields)", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "validation", error: "At least one field is required" });
    const res = await put("/self", {});
    expect(res.status).toBe(400);
    expect(core.fn).toHaveBeenCalled();
  });

  it("400 on empty body (Zod rejects when no fields at all)", async () => {
    const res = await put("/self", null);
    expect(res.status).toBe(400);
    expect(core.fn).not.toHaveBeenCalled();
  });

  it("400 on unknown field (strict schema)", async () => {
    const res = await put("/self", { role: "admin" });
    expect(res.status).toBe(400);
  });

  it("404 when core says not_found", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "not_found", error: "Member not found" });
    const res = await put("/self", { bio: "x" });
    expect(res.status).toBe(404);
  });

  it("401 when auth fails", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "Invalid camp key", status: 401 });
    const res = await put("/self", { bio: "x" });
    expect(res.status).toBe(401);
  });

  it("uses auth.profileId as the update target (self-only)", async () => {
    core.fn.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    await put("/self", { bio: "x" });
    expect(core.fn).toHaveBeenCalledWith(expect.objectContaining({ profileId: "p1", orgId: "org-1" }));
  });
});

describe("PUT /self status policy (playa-0i3qp.11.73)", () => {
  it("adds no status gate of its own: any member embed auth admits may edit their own profile", async () => {
    // Embed auth admits pending, registered and other not-yet-approved members (see auth.test.ts),
    // like the portal profile page; applicants fill in their profile before approval.
    const res = await put("/self", { bio: "hi" });
    expect(res.status).toBe(200);
    expect(core.fn).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", profileId: "p1" }));
  });

  it("answers an inactive member's 401 from embed auth and writes nothing", async () => {
    auth.fn.mockResolvedValue({
      orgId: null,
      profileId: null,
      error: "This membership is no longer active",
      status: 401,
    });
    const res = await put("/self", { bio: "hi" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "This membership is no longer active", code: "auth" });
    expect(core.fn).not.toHaveBeenCalled();
  });
});
