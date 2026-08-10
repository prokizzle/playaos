import { describe, expect, it } from "vitest";

import { buildAuthRedirectUrl, extractCampSlug } from "./login-redirect";

describe("extractCampSlug", () => {
  it("extracts a lowercase slug from a normal portal host", () => {
    expect(extractCampSlug("brc-pickleball.playaos.app", "playaos.app")).toBe("brc-pickleball");
  });

  it("is case-insensitive on both host and base domain", () => {
    expect(extractCampSlug("BRC-Pickleball.PlayaOS.app", "playaos.app")).toBe("brc-pickleball");
  });

  it("returns null for reserved subdomains regardless of case", () => {
    for (const reserved of ["auth", "app", "www", "api", "studio", "status", "docs", "help", "admin"]) {
      expect(extractCampSlug(`${reserved}.playaos.app`, "playaos.app")).toBeNull();
      expect(extractCampSlug(`${reserved.toUpperCase()}.playaos.app`, "playaos.app")).toBeNull();
    }
  });

  it("returns null for the apex domain", () => {
    expect(extractCampSlug("playaos.app", "playaos.app")).toBeNull();
  });

  it("returns null for hosts on a different base domain", () => {
    expect(extractCampSlug("camp.example.com", "playaos.app")).toBeNull();
  });

  it("strips port numbers from both host and base domain", () => {
    expect(extractCampSlug("camp.playaos.local:3000", "playaos.local:3000")).toBe("camp");
  });
});

describe("buildAuthRedirectUrl", () => {
  it("targets /c/<slug>/login for a camp host", () => {
    expect(buildAuthRedirectUrl("waffles.playaos.app", "playaos.app", "/login")).toBe(
      "https://auth.playaos.app/c/waffles/login",
    );
  });

  it("falls back to neutral surface for reserved hosts", () => {
    expect(buildAuthRedirectUrl("help.playaos.app", "playaos.app", "/login")).toBe("https://auth.playaos.app/login");
  });

  it("honors AUTH_APP_URL override for local/CI multi-app", () => {
    const prev = process.env.AUTH_APP_URL;
    process.env.AUTH_APP_URL = "http://auth.playaos.local:3002";
    try {
      expect(buildAuthRedirectUrl("waffles.playaos.local:3001", "playaos.local", "/login")).toBe(
        "http://auth.playaos.local:3002/c/waffles/login",
      );
    } finally {
      if (prev === undefined) delete process.env.AUTH_APP_URL;
      else process.env.AUTH_APP_URL = prev;
    }
  });

  it("strips all trailing slashes from AUTH_APP_URL", () => {
    const prev = process.env.AUTH_APP_URL;
    process.env.AUTH_APP_URL = "http://auth.playaos.local:3002///";
    try {
      expect(buildAuthRedirectUrl("waffles.playaos.local:3001", "playaos.local", "/login")).toBe(
        "http://auth.playaos.local:3002/c/waffles/login",
      );
    } finally {
      if (prev === undefined) delete process.env.AUTH_APP_URL;
      else process.env.AUTH_APP_URL = prev;
    }
  });

  it("includes return_to as an encoded query param when provided", () => {
    expect(
      buildAuthRedirectUrl(
        "waffles.playaos.app",
        "playaos.app",
        "/login",
        new URLSearchParams({ return_to: "/member?ref=email" }),
      ),
    ).toBe("https://auth.playaos.app/c/waffles/login?return_to=%2Fmember%3Fref%3Demail");
  });

  it("forwards arbitrary OAuth callback params verbatim", () => {
    expect(
      buildAuthRedirectUrl(
        "waffles.playaos.app",
        "playaos.app",
        "/login/sso-callback",
        new URLSearchParams({ code: "abc123", state: "xyz", __clerk_handshake: "h-token" }),
      ),
    ).toBe("https://auth.playaos.app/c/waffles/login/sso-callback?code=abc123&state=xyz&__clerk_handshake=h-token");
  });

  it("accepts a pre-built query string", () => {
    expect(buildAuthRedirectUrl("waffles.playaos.app", "playaos.app", "/login", "return_to=%2Fmember")).toBe(
      "https://auth.playaos.app/c/waffles/login?return_to=%2Fmember",
    );
  });

  it("accepts a pre-built query string with a leading question mark", () => {
    expect(buildAuthRedirectUrl("waffles.playaos.app", "playaos.app", "/login", "?return_to=%2Fmember")).toBe(
      "https://auth.playaos.app/c/waffles/login?return_to=%2Fmember",
    );
  });

  it("works for the sso-callback path suffix", () => {
    expect(buildAuthRedirectUrl("waffles.playaos.app", "playaos.app", "/login/sso-callback")).toBe(
      "https://auth.playaos.app/c/waffles/login/sso-callback",
    );
  });

  it("lowercases base domain in the auth host even if caller passed uppercase", () => {
    expect(buildAuthRedirectUrl("waffles.PlayaOS.app", "PlayaOS.app", "/login")).toBe(
      "https://auth.playaos.app/c/waffles/login",
    );
  });
});
