import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveCampBounceUrl } from "./resolve-bounce";

describe("resolveCampBounceUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("always bounces to the slug subdomain so session cookies stay on BASE_DOMAIN", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(await resolveCampBounceUrl("wafflecamp", "/member/dashboard")).toBe(
      "https://wafflecamp.playaos.app/member/dashboard",
    );
  });

  it("defaults to / when return_to is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(await resolveCampBounceUrl("wafflecamp", null)).toBe("https://wafflecamp.playaos.app/");
  });

  it("rejects absolute return_to targets", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(await resolveCampBounceUrl("wafflecamp", "https://evil.com/steal-session")).toBe(
      "https://wafflecamp.playaos.app/",
    );
  });

  it("rejects protocol-relative return_to targets", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(await resolveCampBounceUrl("wafflecamp", "//evil.com/phish")).toBe("https://wafflecamp.playaos.app/");
  });

  it("returns null when BASE_DOMAIN is misconfigured", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "");
    expect(await resolveCampBounceUrl("wafflecamp", "/member")).toBeNull();
  });
});
