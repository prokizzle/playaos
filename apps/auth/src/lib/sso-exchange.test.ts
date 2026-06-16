// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  createServerSupabaseClient: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: mocks.captureException,
}));

import { handleSsoCallback } from "./sso-exchange";

const CALLBACK =
  "https://auth.playaos.app/c/brc/login/sso-callback?code=abc&return_to=%2Fmember&state=s1&mode=login&client_id=pk&code_challenge=ch";
const COMPLETE = "/c/brc/login/complete";
const LOGIN = "/c/brc/login";

function locationOf(res: Response): string {
  return res.headers.get("location") ?? "";
}

describe("handleSsoCallback", () => {
  beforeEach(() => {
    mocks.getUser.mockReset();
    mocks.exchangeCodeForSession.mockReset();
    mocks.captureException.mockReset();
    mocks.createServerSupabaseClient.mockResolvedValue({
      auth: { getUser: mocks.getUser, exchangeCodeForSession: mocks.exchangeCodeForSession },
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to /complete with handoff params (never ?code=) when a session already exists", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } } });

    const res = await handleSsoCallback(new Request(CALLBACK), COMPLETE, LOGIN);

    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    const loc = locationOf(res);
    expect(loc).toContain("/c/brc/login/complete");
    expect(loc).toContain("return_to=%2Fmember");
    expect(loc).not.toContain("code=");
  });

  it("exchanges the code server-side and redirects to /complete on success", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null } });
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });

    const res = await handleSsoCallback(new Request(CALLBACK), COMPLETE, LOGIN);

    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(locationOf(res)).toContain("/c/brc/login/complete");
  });

  it("treats an established session after an exchange error as success", async () => {
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null } })
      .mockResolvedValueOnce({ data: { user: { id: "u1" } } });
    mocks.exchangeCodeForSession.mockResolvedValue({ error: new Error("invalid flow state") });

    const res = await handleSsoCallback(new Request(CALLBACK), COMPLETE, LOGIN);

    expect(locationOf(res)).toContain("/c/brc/login/complete");
    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("redirects to /login with auth_error and captures when exchange fails with no session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    const error = new Error("invalid flow state");
    mocks.exchangeCodeForSession.mockResolvedValue({ error });

    const res = await handleSsoCallback(new Request(CALLBACK), COMPLETE, LOGIN);

    const loc = locationOf(res);
    expect(loc).toContain("/c/brc/login");
    expect(loc).toContain("auth_error=sso");
    // Handoff params are preserved on the failure bounce; the dead code is not.
    expect(loc).toContain("return_to=%2Fmember");
    expect(loc).toContain("client_id=pk");
    expect(loc).not.toContain("code=");
    expect(mocks.captureException).toHaveBeenCalledWith(error, { tags: { area: "auth", flow: "sso-callback" } });
  });

  it("redirects to /login with auth_error when there is no code and no session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });

    const res = await handleSsoCallback(
      new Request("https://auth.playaos.app/c/brc/login/sso-callback"),
      COMPLETE,
      LOGIN,
    );

    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(locationOf(res)).toContain("auth_error=sso");
  });
});
