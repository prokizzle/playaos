import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { verifyState } from "./config";
import { GOOGLE_CALENDAR_SCOPES } from "./constants";
import { buildSignedGoogleAuthUrl } from "./oauth-state";

// getGoogleOAuthConfig() reads these at call time and throws if any is missing.
// No auth mocking is needed — that is the point of extracting this helper.
beforeEach(() => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "test-state-secret");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Pull the signed `state` param back out of a built authorization URL. */
function stateFrom(url: string): string {
  const state = new URL(url).searchParams.get("state");
  expect(state).toBeTruthy();
  return state as string;
}

describe("buildSignedGoogleAuthUrl", () => {
  it("carries every requested scope into the url", () => {
    const url = buildSignedGoogleAuthUrl("user-1", {
      scopes: GOOGLE_CALENDAR_SCOPES,
      returnUrl: "/admin/calendar",
    });

    const scope = new URL(url).searchParams.get("scope");
    for (const s of GOOGLE_CALENDAR_SCOPES) {
      expect(scope).toContain(s);
    }
    expect(scope?.split(" ")).toHaveLength(GOOGLE_CALENDAR_SCOPES.length);
  });

  it("round-trips returnUrl through the signed state", () => {
    const url = buildSignedGoogleAuthUrl("user-1", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/settings/integrations",
    });

    expect(verifyState(stateFrom(url))?.returnUrl).toBe("/admin/settings/integrations");
  });

  it("round-trips userId through the signed state", () => {
    const url = buildSignedGoogleAuthUrl("profile-abc", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/calendar",
    });

    expect(verifyState(stateFrom(url))?.userId).toBe("profile-abc");
  });

  it("records the requested scopes in the signed state", () => {
    const url = buildSignedGoogleAuthUrl("user-1", {
      scopes: GOOGLE_CALENDAR_SCOPES,
      returnUrl: "/admin/calendar",
    });

    expect(verifyState(stateFrom(url))?.requestedScopes).toEqual([...GOOGLE_CALENDAR_SCOPES]);
  });

  it("sets include_granted_scopes only when asked", () => {
    const withFlag = buildSignedGoogleAuthUrl("user-1", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/calendar",
      includeGrantedScopes: true,
    });
    const withoutFlag = buildSignedGoogleAuthUrl("user-1", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/calendar",
    });

    expect(new URL(withFlag).searchParams.get("include_granted_scopes")).toBe("true");
    expect(new URL(withoutFlag).searchParams.has("include_granted_scopes")).toBe(false);
  });

  it("signs the state — a tampered payload does not verify", () => {
    const url = buildSignedGoogleAuthUrl("user-1", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/calendar",
    });

    const signed = stateFrom(url);
    expect(verifyState(signed)).not.toBeNull();

    // Re-encode the payload as a different user, keeping the original signature.
    const [, signature] = signed.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ userId: "attacker", returnUrl: "/admin/calendar", requestedScopes: [] }),
    ).toString("base64url");

    expect(verifyState(`${forgedPayload}.${signature}`)).toBeNull();
  });

  it("does not accept a state signed with the OAuth client secret", () => {
    vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "test-client-secret");
    const signedWithClientSecret = stateFrom(
      buildSignedGoogleAuthUrl("user-1", { scopes: ["https://www.googleapis.com/auth/calendar"], returnUrl: "/admin" }),
    );
    vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "test-state-secret");
    expect(verifyState(signedWithClientSecret)).toBeNull();
  });

  it("targets Google's authorization endpoint with the configured client and redirect", () => {
    const url = new URL(
      buildSignedGoogleAuthUrl("user-1", {
        scopes: ["https://www.googleapis.com/auth/calendar"],
        returnUrl: "/admin/calendar",
      }),
    );

    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("test-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.com/api/auth/google/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("access_type")).toBe("offline");
  });
});
