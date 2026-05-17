import { describe, expect, it } from "vitest";

import { isRegisteredRedirectUri, normalizeOAuthReturnTo } from "./oauth-redirect-uri";

describe("isRegisteredRedirectUri", () => {
  const allowed = ["https://app.example/oauth/callback", "http://localhost:3000/cb"];

  it("accepts an exact HTTPS match", () => {
    expect(isRegisteredRedirectUri("https://app.example/oauth/callback", allowed)).toBe(true);
  });

  it("rejects query string when registration has no matching query", () => {
    expect(isRegisteredRedirectUri("https://app.example/oauth/callback?x=1", allowed)).toBe(false);
  });

  it("rejects subdomain / prefix bypass on allowlisted origin", () => {
    expect(isRegisteredRedirectUri("https://app.example.evil.com/oauth/callback", allowed)).toBe(false);
    expect(isRegisteredRedirectUri("https://app.example/", allowed)).toBe(false);
  });

  it("rejects unsupported schemes and fragments", () => {
    expect(isRegisteredRedirectUri("javascript:alert(1)", allowed)).toBe(false);
    expect(isRegisteredRedirectUri("https://app.example/oauth/callback#x", allowed)).toBe(false);
  });

  it("rejects userinfo abuse", () => {
    expect(isRegisteredRedirectUri("https://evil@app.example/oauth/callback", allowed)).toBe(false);
  });

  it("accepts registered localhost URI", () => {
    expect(isRegisteredRedirectUri("http://localhost:3000/cb", allowed)).toBe(true);
  });

  it("rejects plain HTTP redirect away from loopback", () => {
    expect(isRegisteredRedirectUri("http://malicious.example/cb", allowed)).toBe(false);
  });
});

describe("normalizeOAuthReturnTo", () => {
  it("returns trimmed HTTPS URI when valid", () => {
    expect(normalizeOAuthReturnTo("  https://app.example/oauth/callback  ")).toBe("https://app.example/oauth/callback");
  });

  it("returns null for invalid schemes", () => {
    expect(normalizeOAuthReturnTo("javascript:alert(1)")).toBeNull();
    expect(normalizeOAuthReturnTo("\t")).toBeNull();
  });

  it("matches allowlist check on the trimmed value", () => {
    const allowed = ["https://app.example/oauth/callback"];
    const normalized = normalizeOAuthReturnTo(" https://app.example/oauth/callback ");
    expect(normalized).not.toBeNull();
    expect(isRegisteredRedirectUri(normalized ?? "", allowed)).toBe(true);
  });
});
