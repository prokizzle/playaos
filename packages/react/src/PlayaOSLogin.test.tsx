import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaOSLogin } from "./PlayaOSLogin.js";

describe("<PlayaOSLogin>", () => {
  const originalAssign = window.location.assign;
  const assignSpy = vi.fn();

  beforeEach(() => {
    sessionStorage.clear();
    assignSpy.mockReset();
    Object.defineProperty(window, "location", {
      value: { ...window.location, assign: assignSpy },
      writable: true,
    });
    // Deterministic crypto for PKCE generation.
    vi.spyOn(crypto, "getRandomValues").mockImplementation((arr: ArrayBufferView | null) => {
      if (arr && "length" in arr) {
        const view = arr as Uint8Array;
        for (let i = 0; i < view.length; i++) view[i] = i;
      }
      return arr as ArrayBufferView;
    });
    vi.spyOn(crypto, "randomUUID").mockReturnValue("fixed-state-uuid-0000-0000-0000-000000000000");
    vi.spyOn(crypto.subtle, "digest").mockResolvedValue(new Uint8Array(32).fill(7).buffer as ArrayBuffer);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "location", {
      value: { ...window.location, assign: originalAssign },
      writable: true,
    });
  });

  it("renders a button with the provided children", () => {
    render(
      <PlayaOSLogin clientId="pk_oauth_x" slug="camp-a" returnTo="https://camp.example.com/cb">
        My Custom Label
      </PlayaOSLogin>,
    );
    expect(screen.getByRole("button", { name: "My Custom Label" })).toBeTruthy();
  });

  it("renders a fallback 'Sign in' label when no children provided", () => {
    render(<PlayaOSLogin clientId="pk_oauth_x" slug="camp-a" returnTo="https://camp.example.com/cb" />);
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("on click → persists PKCE verifier, state, redirect_uri to sessionStorage", async () => {
    render(
      <PlayaOSLogin clientId="pk_oauth_x" slug="camp-a" returnTo="https://camp.example.com/cb">
        Go
      </PlayaOSLogin>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    // Allow the async onClick handler + microtask queue to flush.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sessionStorage.getItem("playaos_pkce_verifier")).toBeTruthy();
    expect(sessionStorage.getItem("playaos_state")).toBe("fixed-state-uuid-0000-0000-0000-000000000000");
    expect(sessionStorage.getItem("playaos_redirect_uri")).toBe("https://camp.example.com/cb");
  });

  it("on click → calls window.location.assign with the expected URL shape", async () => {
    render(
      <PlayaOSLogin
        clientId="pk_oauth_xyz"
        slug="camp-a"
        returnTo="https://camp.example.com/cb"
        authBaseUrl="https://auth.example.test"
      >
        Go
      </PlayaOSLogin>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(assignSpy).toHaveBeenCalledTimes(1);
    const url = new URL(assignSpy.mock.calls[0][0]);
    expect(url.origin).toBe("https://auth.example.test");
    expect(url.pathname).toBe("/c/camp-a/login");
    expect(url.searchParams.get("client_id")).toBe("pk_oauth_xyz");
    expect(url.searchParams.get("return_to")).toBe("https://camp.example.com/cb");
    expect(url.searchParams.get("state")).toBe("fixed-state-uuid-0000-0000-0000-000000000000");
    expect(url.searchParams.get("mode")).toBe("exchange");
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
  });

  it("defaults to https://auth.playaos.app when authBaseUrl omitted", async () => {
    render(
      <PlayaOSLogin clientId="pk_oauth_x" slug="camp-a" returnTo="https://camp.example.com/cb">
        Go
      </PlayaOSLogin>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(new URL(assignSpy.mock.calls[0][0]).origin).toBe("https://auth.playaos.app");
  });
});
