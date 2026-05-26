import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayaOSAuth } from "./usePlayaOSAuth.js";

function setLocation(search: string) {
  Object.defineProperty(window, "location", {
    value: {
      ...window.location,
      href: `https://camp.example.com/cb${search}`,
      search,
    },
    writable: true,
  });
}

describe("usePlayaOSAuth", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("with ?code=…&state=… + matching state → POSTs exchange and exposes idToken", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "test-state");
    sessionStorage.setItem("playaos_redirect_uri", "https://camp.example.com/cb");
    setLocation("?code=auth-code-1&state=test-state");

    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ idToken: "id-token-xyz" }), { status: 200 }));

    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(result.current.idToken).toBe("id-token-xyz"));
    expect(result.current.error).toBeNull();

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("https://auth.playaos.app/api/auth/v1/exchange");
    expect((init as RequestInit).method).toBe("POST");
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toEqual({
      code: "auth-code-1",
      code_verifier: "verifier-abc",
      client_id: "pk_oauth_x",
      redirect_uri: "https://camp.example.com/cb",
    });

    // Sessionstorage values cleared.
    expect(sessionStorage.getItem("playaos_pkce_verifier")).toBeNull();
    expect(sessionStorage.getItem("playaos_state")).toBeNull();
  });

  it("with mismatched state → sets error=state_mismatch; does NOT call fetch", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "expected-state");
    setLocation("?code=auth-code-1&state=tampered");

    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(result.current.error).toBe("state_mismatch"));
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.idToken).toBeNull();
  });

  it("with no code in URL → no-op (no fetch, no error)", async () => {
    setLocation("");
    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));
    // Let the effect run.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.idToken).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("with server-returned error → exposes that error", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "test-state");
    setLocation("?code=auth-code-1&state=test-state");

    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "pkce_mismatch" }), { status: 400 }));

    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(result.current.error).toBe("pkce_mismatch"));
    expect(result.current.idToken).toBeNull();
  });

  it("fetch reject → exposes exchange_failed", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "test-state");
    sessionStorage.setItem("playaos_redirect_uri", "https://camp.example.com/cb");
    setLocation("?code=auth-code-1&state=test-state");

    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("network"));

    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(result.current.error).toBe("exchange_failed"));
    expect(sessionStorage.getItem("playaos_pkce_verifier")).toBeNull();
    expect(sessionStorage.getItem("playaos_state")).toBeNull();
    expect(sessionStorage.getItem("playaos_redirect_uri")).toBeNull();
  });

  it("clears OAuth state before invoking exchange", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "test-state");
    sessionStorage.setItem("playaos_redirect_uri", "https://camp.example.com/cb");
    setLocation("?code=auth-code-1&state=test-state");

    vi.mocked(fetch).mockImplementationOnce(async () => {
      expect(sessionStorage.getItem("playaos_pkce_verifier")).toBeNull();
      expect(sessionStorage.getItem("playaos_state")).toBeNull();
      expect(sessionStorage.getItem("playaos_redirect_uri")).toBeNull();
      return new Response(JSON.stringify({ error: "pkce_mismatch" }), { status: 400 });
    });

    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(result.current.error).toBe("pkce_mismatch"));
  });

  it("replaying the callback after a failed exchange returns state_mismatch", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "test-state");
    sessionStorage.setItem("playaos_redirect_uri", "https://camp.example.com/cb");
    setLocation("?code=auth-code-1&state=test-state");

    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("network"));

    const first = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(first.result.current.error).toBe("exchange_failed"));
    first.unmount();

    vi.mocked(fetch).mockClear();
    setLocation("?code=auth-code-1&state=test-state");

    const replay = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(replay.result.current.error).toBe("state_mismatch"));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("with non-2xx response lacking error field → exposes exchange_failed", async () => {
    sessionStorage.setItem("playaos_pkce_verifier", "verifier-abc");
    sessionStorage.setItem("playaos_state", "test-state");
    setLocation("?code=auth-code-1&state=test-state");

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "internal error" }), { status: 500 }),
    );

    const { result } = renderHook(() => usePlayaOSAuth({ clientId: "pk_oauth_x" }));

    await waitFor(() => expect(result.current.error).toBe("exchange_failed"));
    expect(result.current.idToken).toBeNull();
  });
});
