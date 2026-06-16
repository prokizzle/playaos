// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../../lib/supabase/user-admin", () => ({
  inviteSupabaseUser: vi.fn(),
}));

const { inviteSupabaseUser } = await import("../../../../../lib/supabase/user-admin");
const { POST } = await import("./route");

function makeRequest(body: unknown, token = "admin-token") {
  return new Request("https://auth.playaos.app/api/admin/users/invite", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/users/invite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", "admin-token");
    vi.mocked(inviteSupabaseUser).mockResolvedValue({ userId: "supa-user-1", existed: false });
  });

  it("rejects a missing/invalid bearer token with 401", async () => {
    const res = await POST(makeRequest({ email: "a@b.com" }, "wrong-token") as never);
    expect(res.status).toBe(401);
    expect(inviteSupabaseUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid body (missing email) with 400", async () => {
    const res = await POST(makeRequest({ redirectTo: "https://x.com" }) as never);
    expect(res.status).toBe(400);
    expect(inviteSupabaseUser).not.toHaveBeenCalled();
  });

  it("invites the user and returns 201 with userId for an authorized caller", async () => {
    const res = await POST(
      makeRequest({ email: "new@example.com", redirectTo: "https://camp.playaos.app/welcome" }) as never,
    );
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ userId: "supa-user-1", existed: false });
    expect(inviteSupabaseUser).toHaveBeenCalledWith({
      email: "new@example.com",
      redirectTo: "https://camp.playaos.app/welcome",
    });
  });

  it("returns 502 when the invite wrapper throws", async () => {
    vi.mocked(inviteSupabaseUser).mockRejectedValue(new Error("already registered"));
    const res = await POST(makeRequest({ email: "dup@example.com" }) as never);
    expect(res.status).toBe(502);
  });
});
