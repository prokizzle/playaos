import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearAuth,
  ensureFreshToken,
  getAuthState,
  getToken,
  isExpired,
  isExpiring,
  openAuthPopup,
  refreshAuth,
  setToken,
} from "../auth";

afterEach(() => {
  clearAuth();
});

const nowSec = () => Math.floor(Date.now() / 1000);

/** A syntactically-valid JWT (`h.<payload>.s`) whose payload carries the given `exp` (seconds). */
function jwtWithExp(expSec: number): string {
  const payload = btoa(JSON.stringify({ exp: expSec }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `h.${payload}.s`;
}

describe("getAuthState / getToken / setToken / clearAuth", () => {
  it("starts with null token", () => {
    expect(getToken()).toBeNull();
  });

  it("stores and retrieves token", () => {
    setToken("jwt-token-123", "profile-1");

    expect(getToken()).toBe("jwt-token-123");
    // No decodable `exp` in this opaque string → expiresAt is null.
    expect(getAuthState()).toEqual({ token: "jwt-token-123", profileId: "profile-1", expiresAt: null });
  });

  it("clears token", () => {
    setToken("jwt-token-123", "profile-1");
    clearAuth();

    expect(getToken()).toBeNull();
  });
});

describe("openAuthPopup", () => {
  let origOpen: typeof window.open;

  beforeEach(() => {
    origOpen = window.open;
  });

  afterEach(() => {
    window.open = origOpen;
  });

  it("rejects when popup is blocked", async () => {
    window.open = vi.fn().mockReturnValue(null);

    await expect(openAuthPopup("pk_live_test")).rejects.toThrow("popup blocked");
  });
});

describe("expiry tracking (PLA-806)", () => {
  it("decodes expiresAt from the JWT exp claim", () => {
    const exp = nowSec() + 3600;
    setToken(jwtWithExp(exp), "p1");
    expect(getAuthState().expiresAt).toBe(exp * 1000);
  });

  it("uses the decoded exp as authoritative, falling back to a posted expiresAt only when absent", () => {
    const exp = nowSec() + 3600;
    setToken(jwtWithExp(exp), "p1", 123_000); // decoded exp wins over the posted value
    expect(getAuthState().expiresAt).toBe(exp * 1000);
    setToken("opaque-no-exp", "p1", 123_000); // no decodable exp → posted value used
    expect(getAuthState().expiresAt).toBe(123_000);
  });

  it("isExpiring is true within the buffer and false when far from expiry", () => {
    setToken(jwtWithExp(nowSec() + 3600), "p1");
    expect(isExpiring(60)).toBe(false);
    expect(isExpired()).toBe(false);
    setToken(jwtWithExp(nowSec() + 30), "p1"); // 30s out, inside the 60s buffer
    expect(isExpiring(60)).toBe(true);
    expect(isExpired()).toBe(false);
  });

  it("isExpired is true once expiry has passed; both are false with no token", () => {
    setToken(jwtWithExp(nowSec() - 10), "p1");
    expect(isExpired()).toBe(true);
    clearAuth();
    expect(isExpiring()).toBe(false);
    expect(isExpired()).toBe(false);
  });
});

describe("refreshAuth / ensureFreshToken (PLA-806)", () => {
  let origOpen: typeof window.open;
  beforeEach(() => {
    origOpen = window.open;
  });
  afterEach(() => {
    window.open = origOpen;
  });

  it("ensureFreshToken returns the current token without a popup when it is fresh", async () => {
    const openSpy = vi.fn();
    window.open = openSpy;
    setToken(jwtWithExp(nowSec() + 3600), "p1");
    await expect(ensureFreshToken("pk_live_x")).resolves.toBe(getToken());
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("refreshAuth single-flights concurrent refreshes onto one popup", async () => {
    vi.useFakeTimers();
    try {
      const popup = { closed: false, close: vi.fn() };
      const openSpy = vi.fn().mockReturnValue(popup);
      window.open = openSpy;

      const p1 = refreshAuth("pk_live_x");
      const p2 = refreshAuth("pk_live_x");
      expect(p1).toBe(p2); // deduped onto one popup
      expect(openSpy).toHaveBeenCalledTimes(1);

      // Attach the rejection expectation BEFORE advancing timers, so the (async) rejection during
      // advanceTimers is never momentarily unhandled.
      const rejectP1 = expect(p1).rejects.toThrow(/closed/);
      popup.closed = true; // popup closes without completing → in-flight promise rejects + resets
      await vi.advanceTimersByTimeAsync(600);
      await rejectP1;

      // A later refresh opens a fresh popup (single-flight cleared).
      const p3 = refreshAuth("pk_live_x");
      expect(openSpy).toHaveBeenCalledTimes(2);
      const rejectP3 = expect(p3).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(600);
      await rejectP3;
    } finally {
      vi.useRealTimers();
    }
  });
});
