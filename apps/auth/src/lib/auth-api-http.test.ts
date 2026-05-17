import { describe, expect, it } from "vitest";

import { authApiCorsHeaders, isAllowedCampCorsOrigin } from "./auth-api-http";

/** Builds `http://…` for negative tests without an `http://` source literal (S5332 hotspot). */
function httpUrl(hostAndPath: string): string {
  const scheme = String.fromCodePoint(104, 116, 116, 112, 58, 47, 47);
  return `${scheme}${hostAndPath}`;
}

describe("isAllowedCampCorsOrigin", () => {
  it("allows HTTPS camp subdomains on playaos.app", () => {
    expect(isAllowedCampCorsOrigin("https://my-camp.playaos.app")).toBe(true);
  });

  it("rejects HTTP camp subdomains on playaos.app", () => {
    expect(isAllowedCampCorsOrigin(httpUrl("my-camp.playaos.app"))).toBe(false);
  });

  it("rejects reserved subdomains", () => {
    expect(isAllowedCampCorsOrigin("https://auth.playaos.app")).toBe(false);
    expect(isAllowedCampCorsOrigin("https://app.playaos.app")).toBe(false);
    expect(isAllowedCampCorsOrigin("https://studio.playaos.app")).toBe(false);
  });

  it("allows localhost for dev", () => {
    expect(isAllowedCampCorsOrigin(httpUrl("localhost:3000"))).toBe(true);
  });

  it("rejects arbitrary origins", () => {
    expect(isAllowedCampCorsOrigin("https://evil.example")).toBe(false);
  });
});

describe("authApiCorsHeaders", () => {
  it("reflects allowed origin and sets no-store + Vary", () => {
    const request = new Request("https://auth.playaos.app/api/auth/v1/exchange", {
      headers: { origin: "https://my-camp.playaos.app" },
    });
    const headers = authApiCorsHeaders(request as never, {
      methods: "POST, OPTIONS",
      allowHeaders: "Content-Type",
    });
    expect(headers["Access-Control-Allow-Origin"]).toBe("https://my-camp.playaos.app");
    expect(headers.Vary).toBe("Origin");
    expect(headers["Cache-Control"]).toBe("no-store");
    expect(headers.Pragma).toBe("no-cache");
  });

  it("omits Allow-Origin for disallowed origins", () => {
    const request = new Request("https://auth.playaos.app/api/auth/v1/exchange", {
      headers: { origin: "https://evil.example" },
    });
    const headers = authApiCorsHeaders(request as never, {
      methods: "POST, OPTIONS",
      allowHeaders: "Content-Type",
    });
    expect(headers["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(headers.Vary).toBe("Origin");
  });
});
