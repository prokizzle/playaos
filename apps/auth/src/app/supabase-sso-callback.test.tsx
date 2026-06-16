// @vitest-environment jsdom

import { act, StrictMode } from "react";

import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  createBrowserSupabaseClient: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getSession: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  createBrowserSupabaseClient: mocks.createBrowserSupabaseClient,
}));

vi.mock("@sentry/nextjs", () => ({
  addBreadcrumb: mocks.addBreadcrumb,
  captureException: mocks.captureException,
  captureMessage: mocks.captureMessage,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

import { SupabaseSsoCallback } from "./supabase-sso-callback";

const CALLBACK_PATH =
  "/login/sso-callback?code=oauth-code&return_to=%2Fmember&state=state-1&mode=login&client_id=pk_test&code_challenge=challenge&ignored=value";

interface ReactActGlobal {
  IS_REACT_ACT_ENVIRONMENT: boolean;
}

interface TestWindowWithSsoExchangeCache extends Window {
  __playaosSsoExchangeCache?: {
    inflight: Map<string, unknown>;
    settled: Map<string, unknown>;
  };
}

describe("SupabaseSsoCallback", () => {
  let container: HTMLDivElement;
  let root: Root;
  let callbackUrl: string;

  beforeEach(() => {
    (globalThis as typeof globalThis & ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    window.history.pushState({}, "", CALLBACK_PATH);
    callbackUrl = new URL(CALLBACK_PATH, window.location.origin).toString();
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    // No pre-existing session by default, so the callback proceeds to the
    // (deduped) code exchange rather than short-circuiting.
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    mocks.createBrowserSupabaseClient.mockReturnValue({
      auth: { exchangeCodeForSession: mocks.exchangeCodeForSession, getSession: mocks.getSession },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as TestWindowWithSsoExchangeCache).__playaosSsoExchangeCache;
    vi.clearAllMocks();
  });

  it("exchanges the OAuth code once under Strict Mode and forwards handoff params", async () => {
    await act(async () => {
      root.render(
        <StrictMode>
          <SupabaseSsoCallback completePath="/login/complete" />
        </StrictMode>,
      );
    });

    expect(mocks.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith(callbackUrl);
    expect(mocks.replace).toHaveBeenCalledWith(
      "/login/complete?return_to=%2Fmember&state=state-1&code_challenge=challenge&mode=login&client_id=pk_test",
    );
  });

  it("strips the dead code and warns (not captures) on a flow-state error", async () => {
    const error = new Error("invalid flow state, no valid flow state found");
    mocks.exchangeCodeForSession.mockResolvedValue({ error });

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    // The single-use code is dead: strip ?code= so a reload can't re-exchange it.
    expect(new URL(window.location.href).searchParams.has("code")).toBe(false);
    // Expected user/env error — report at warning level, not as an exception.
    expect(mocks.captureException).not.toHaveBeenCalled();
    expect(mocks.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining("terminal"),
      expect.objectContaining({ level: "warning" }),
    );
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Sign-in failed");
    expect(container.textContent).toContain("Your sign-in link is no longer valid");
    // Restart link forwards the allowlisted handoff params (never ?code=).
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      "/login?return_to=%2Fmember&state=state-1&code_challenge=challenge&mode=login&client_id=pk_test",
    );
  });

  it("treats a missing PKCE verifier as terminal (strips code, warns, no capture)", async () => {
    // Client-side AuthPKCECodeVerifierMissingError — the verifier cookie is gone,
    // so the exchange can never succeed on retry. Should be handled like a
    // flow-state error, not captured as an unexpected exception (PLAYAOS-AUTH-3).
    const error = Object.assign(new Error("PKCE code verifier not found in storage."), {
      name: "AuthPKCECodeVerifierMissingError",
    });
    mocks.exchangeCodeForSession.mockResolvedValue({ error });

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    expect(new URL(window.location.href).searchParams.has("code")).toBe(false);
    expect(mocks.captureException).not.toHaveBeenCalled();
    expect(mocks.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining("terminal"),
      expect.objectContaining({
        level: "warning",
        extra: expect.objectContaining({ hasVerifierCookie: expect.any(Boolean) }),
      }),
    );
    expect(container.textContent).toContain("Your sign-in link is no longer valid");
  });

  it("shows the terminal error without exchanging when the URL has no code", async () => {
    // e.g. a reload after a failed exchange stripped ?code=, or a direct visit.
    window.history.pushState({}, "", "/login/sso-callback?return_to=%2Fmember");

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(mocks.captureException).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Your sign-in link is no longer valid");
  });

  it("captures and keeps the code on a transient (non-flow-state) exchange error", async () => {
    const error = new Error("network request failed");
    mocks.exchangeCodeForSession.mockResolvedValue({ error });

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    // The code may still be live — leave it in the URL so a reload can retry.
    expect(new URL(window.location.href).searchParams.has("code")).toBe(true);
    expect(mocks.captureException).toHaveBeenCalledWith(error, {
      tags: { area: "auth", flow: "sso-callback" },
    });
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(container.textContent).toContain("network request failed");
  });

  it("retries the exchange on remount after a transient error (does not cache failures)", async () => {
    // A transient failure must not be cached — a remount has to be able to retry
    // rather than replaying the stale error and blocking sign-in.
    mocks.exchangeCodeForSession.mockResolvedValueOnce({ error: new Error("network blip") });

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    act(() => root.unmount());
    root = createRoot(container);

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    // First call failed; the remount retries and succeeds (default mock).
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledTimes(2);
    expect(mocks.replace).toHaveBeenCalled();
  });

  it("does not re-exchange the same OAuth callback after a remount", async () => {
    // First load has no session and performs the exchange; the successful
    // exchange establishes a session, so the remount short-circuits on
    // getSession() instead of re-exchanging the (now consumed + stripped) code.
    mocks.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValue({ data: { session: { user: { id: "u1" } } }, error: null });

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    act(() => root.unmount());
    root = createRoot(container);

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    expect(mocks.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith(callbackUrl);
  });

  it("skips the exchange when a session already exists (idempotent reload)", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } }, error: null });

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith(
      "/login/complete?return_to=%2Fmember&state=state-1&code_challenge=challenge&mode=login&client_id=pk_test",
    );
  });

  it("reuses the in-flight exchange across a remount", async () => {
    let resolveExchange: ((value: { error: null }) => void) | undefined;
    const pendingExchange = new Promise<{ error: null }>((resolve) => {
      resolveExchange = resolve;
    });
    mocks.exchangeCodeForSession.mockReturnValue(pendingExchange);

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    act(() => root.unmount());
    root = createRoot(container);

    await act(async () => {
      root.render(<SupabaseSsoCallback completePath="/login/complete" />);
    });

    expect(mocks.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith(callbackUrl);

    await act(async () => {
      resolveExchange?.({ error: null });
      await pendingExchange;
    });
  });
});
