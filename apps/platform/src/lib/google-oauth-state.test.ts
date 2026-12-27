import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "test-state-secret");

import { signOrgGoogleState, verifyOrgGoogleState } from "./google-oauth-state";

describe("org Google OAuth state", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "test-state-secret");
  });

  it("round-trips a signed state", () => {
    const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
    expect(verifyOrgGoogleState(token)).toEqual({ orgId: "org-1", connectedByUserId: "user-1" });
  });

  it("rejects a tampered state", () => {
    const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
    const tampered = `${token.slice(0, token.indexOf(".") + 1)}deadbeef`;
    expect(verifyOrgGoogleState(tampered)).toBeNull();
  });

  it("signs with GOOGLE_OAUTH_STATE_SECRET, not the OAuth client secret", () => {
    const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-state-secret");
    vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "a-different-secret");
    expect(verifyOrgGoogleState(token)).toBeNull();
  });

  it("refuses to sign without GOOGLE_OAUTH_STATE_SECRET", () => {
    vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    expect(() => signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" })).toThrow(
      "GOOGLE_OAUTH_STATE_SECRET is required",
    );
  });

  it("rejects malformed input", () => {
    expect(verifyOrgGoogleState("not-a-token")).toBeNull();
  });

  it("rejects a state older than 10 minutes", () => {
    vi.useFakeTimers();
    try {
      const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
      vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      expect(verifyOrgGoogleState(token)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("accepts a state younger than 10 minutes", () => {
    vi.useFakeTimers();
    try {
      const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
      vi.advanceTimersByTime(9 * 60 * 1000);
      expect(verifyOrgGoogleState(token)).toEqual({ orgId: "org-1", connectedByUserId: "user-1" });
    } finally {
      vi.useRealTimers();
    }
  });
});
