// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn(),
  getGlobalAccountById: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  getGlobalAccountById: (...a: unknown[]) => mocks.getGlobalAccountById(...a),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    auth: {
      getUser: mocks.getUser,
      oauth: { approveAuthorization: mocks.approveAuthorization, denyAuthorization: mocks.denyAuthorization },
    },
  }),
}));

const { POST } = await import("./route");

function req(fields: Record<string, string>) {
  const body = new URLSearchParams(fields);
  return new Request("https://auth.playaos.app/api/oauth/decision", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
}

describe("POST /api/oauth/decision", () => {
  beforeEach(() => {
    mocks.getUser.mockReset();
    mocks.approveAuthorization.mockReset();
    mocks.denyAuthorization.mockReset();
    mocks.getGlobalAccountById.mockReset();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "u@x.com" } } });
    mocks.getGlobalAccountById.mockResolvedValue({
      id: "user-1",
      email: "u@x.com",
      firstName: null,
      lastName: null,
      status: "active",
    });
  });

  it("303-redirects to login (return_to consent) when the session has expired", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null } });
    const res = await POST(req({ decision: "approve", authorization_id: "auth-1" }));
    expect(res.status).toBe(303);
    const loc = res.headers.get("location") ?? "";
    expect(loc).toContain("/login?return_to=");
    expect(loc).toContain(encodeURIComponent("/oauth/consent?authorization_id=auth-1"));
    expect(mocks.approveAuthorization).not.toHaveBeenCalled();
  });

  it("303-redirects to login when the global account is inactive", async () => {
    mocks.getGlobalAccountById.mockResolvedValueOnce({
      id: "user-1",
      email: "u@x.com",
      firstName: null,
      lastName: null,
      status: "inactive",
    });
    const res = await POST(req({ decision: "approve", authorization_id: "auth-1" }));
    expect(res.status).toBe(303);
    expect(mocks.approveAuthorization).not.toHaveBeenCalled();
  });

  it("400s on a missing authorization_id", async () => {
    const res = await POST(req({ decision: "approve" }));
    expect(res.status).toBe(400);
    expect(mocks.approveAuthorization).not.toHaveBeenCalled();
  });

  it("400s on an invalid decision", async () => {
    const res = await POST(req({ decision: "maybe", authorization_id: "auth-1" }));
    expect(res.status).toBe(400);
  });

  it("400s on a whitespace-only authorization_id", async () => {
    const res = await POST(req({ decision: "approve", authorization_id: "   " }));
    expect(res.status).toBe(400);
    expect(mocks.approveAuthorization).not.toHaveBeenCalled();
  });

  it("400s on an unparseable form body instead of throwing a 500", async () => {
    const bad = new Request("https://auth.playaos.app/api/oauth/decision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-form-data",
    });
    const res = await POST(bad);
    expect(res.status).toBe(400);
    expect(mocks.approveAuthorization).not.toHaveBeenCalled();
  });

  it("approves and 303-redirects to the client callback", async () => {
    mocks.approveAuthorization.mockResolvedValue({
      data: { redirect_url: "https://chatgpt.com/connector/oauth/x?code=abc&state=s" },
      error: null,
    });
    const res = await POST(req({ decision: "approve", authorization_id: "auth-1" }));
    expect(mocks.approveAuthorization).toHaveBeenCalledWith("auth-1", { skipBrowserRedirect: true });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://chatgpt.com/connector/oauth/x?code=abc&state=s");
    // The redirect Location carries the auth code — must not be cached.
    expect(res.headers.get("cache-control")).toBe("private, no-cache, no-store, max-age=0, must-revalidate");
    expect(res.headers.get("pragma")).toBe("no-cache");
  });

  it("denies and 303-redirects with the error", async () => {
    mocks.denyAuthorization.mockResolvedValue({
      data: { redirect_url: "https://chatgpt.com/connector/oauth/x?error=access_denied" },
      error: null,
    });
    const res = await POST(req({ decision: "deny", authorization_id: "auth-1" }));
    expect(mocks.denyAuthorization).toHaveBeenCalledWith("auth-1", { skipBrowserRedirect: true });
    expect(res.status).toBe(303);
  });

  it("400s when the SDK returns an error", async () => {
    mocks.approveAuthorization.mockResolvedValue({ data: null, error: { message: "authorization expired" } });
    const res = await POST(req({ decision: "approve", authorization_id: "auth-1" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "authorization expired" });
  });
});
