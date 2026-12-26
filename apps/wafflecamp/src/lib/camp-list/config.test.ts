import { afterEach, describe, expect, it, vi } from "vitest";

import { getCampListUrl } from "./config";

describe("getCampListUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null when NEXT_PUBLIC_CAMP_LIST_URL is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
    expect(getCampListUrl()).toBeNull();
  });

  it("returns null for a blank value", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "   ");
    expect(getCampListUrl()).toBeNull();
  });

  it("returns null for a value that is not an http(s) URL", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "not a url");
    expect(getCampListUrl()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "javascript:alert(1)");
    expect(getCampListUrl()).toBeNull();
  });

  it("returns the configured URL without a trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com/");
    expect(getCampListUrl()).toBe("https://camp-list.example.com");
  });
});
