import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");

import { signOrgGoogleState, verifyOrgGoogleState } from "./google-oauth-state";

describe("org Google OAuth state", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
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
