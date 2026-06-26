import { describe, expect, it } from "vitest";

import { buildPortalRequestUrl, getPortalRequestOrigin } from "./request-origin";

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe("getPortalRequestOrigin", () => {
  it("uses x-org-host for production portal requests", () => {
    expect(
      getPortalRequestOrigin(
        headers({
          host: "playa-os-portal.vercel.app",
          "x-org-host": "wafflecamp.playaos.app",
          "x-forwarded-proto": "https",
        }),
      ),
    ).toBe("https://wafflecamp.playaos.app");
  });

  it("keeps localhost ports in direct dev requests", () => {
    expect(getPortalRequestOrigin(headers({ host: "localhost:3000", "x-org-host": "dev.playaos.app" }))).toBe(
      "http://localhost:3000",
    );
  });

  it("honors forwarded proto for local TLS proxy requests", () => {
    expect(getPortalRequestOrigin(headers({ host: "wafflecamp.playaos.local", "x-forwarded-proto": "https" }))).toBe(
      "https://wafflecamp.playaos.local",
    );
  });

  it("returns null when no usable host header is present", () => {
    expect(getPortalRequestOrigin(headers({}))).toBeNull();
  });
});

describe("buildPortalRequestUrl", () => {
  it("builds absolute URLs from a request-relative path", () => {
    expect(
      buildPortalRequestUrl(
        headers({ host: "internal.vercel.app", "x-org-host": "camp.playaos.app" }),
        "/apply?ref=a%20b",
      ),
    ).toBe("https://camp.playaos.app/apply?ref=a%20b");
  });

  it("returns null instead of throwing when no origin can be resolved", () => {
    expect(buildPortalRequestUrl(headers({}), "/apply?ref=test")).toBeNull();
  });
});
