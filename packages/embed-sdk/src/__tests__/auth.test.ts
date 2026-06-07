import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearAuth, getAuthState, getToken, openAuthPopup, setToken } from "../auth";

afterEach(() => {
  clearAuth();
});

describe("getAuthState / getToken / setToken / clearAuth", () => {
  it("starts with null token", () => {
    expect(getToken()).toBeNull();
  });

  it("stores and retrieves token", () => {
    setToken("jwt-token-123", "profile-1");

    expect(getToken()).toBe("jwt-token-123");
    expect(getAuthState()).toEqual({ token: "jwt-token-123", profileId: "profile-1" });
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
