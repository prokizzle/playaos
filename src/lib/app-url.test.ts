import { afterEach, describe, expect, it, vi } from "vitest";

// Mock getCampBranding so we can control the appUrl it returns without
// fighting jsdom's window.location.origin fallback inside getCampBranding.
const mockGetCampBranding = vi.fn();
vi.mock("@playa-os/portal-data/config/camp", () => ({
  getCampBranding: (...args: unknown[]) => mockGetCampBranding(...args),
}));

import { getAppUrl } from "./app-url";

describe("getAppUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockGetCampBranding.mockReset();
  });

  it("returns camp.appUrl when getCampBranding provides a value", () => {
    mockGetCampBranding.mockReturnValue({ appUrl: "http://localhost:3000" });
    expect(getAppUrl()).toBe("http://localhost:3000");
  });

  it("returns camp.appUrl when set to a real domain", () => {
    mockGetCampBranding.mockReturnValue({ appUrl: "https://app.example.com" });
    expect(getAppUrl()).toBe("https://app.example.com");
  });

  it("falls back to VERCEL_URL when camp.appUrl is empty", () => {
    mockGetCampBranding.mockReturnValue({ appUrl: "" });
    vi.stubEnv("VERCEL_URL", "camp-abc123.vercel.app");
    expect(getAppUrl()).toBe("https://camp-abc123.vercel.app");
  });

  it("returns empty string when camp.appUrl is empty and VERCEL_URL is unset", () => {
    mockGetCampBranding.mockReturnValue({ appUrl: "" });
    delete process.env.VERCEL_URL;
    expect(getAppUrl()).toBe("");
  });

  it("prefers camp.appUrl over VERCEL_URL when both are available", () => {
    mockGetCampBranding.mockReturnValue({ appUrl: "https://app.example.com" });
    vi.stubEnv("VERCEL_URL", "camp-abc123.vercel.app");
    expect(getAppUrl()).toBe("https://app.example.com");
  });
});
