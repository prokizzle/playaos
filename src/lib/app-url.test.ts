import { afterEach, describe, expect, it } from "vitest";

import { getAppUrl } from "./app-url";

describe("getAppUrl", () => {
  const ORIGINAL_ENV = process.env;

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns NEXT_PUBLIC_APP_URL when set (even if localhost)", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    expect(getAppUrl()).toBe("http://localhost:3000");
  });

  it("returns empty or VERCEL_URL when NEXT_PUBLIC_APP_URL is unset", () => {
    process.env.VERCEL_ENV = "production";
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;
    expect(getAppUrl()).toBe("");
  });

  it("uses NEXT_PUBLIC_APP_URL when set to a real domain", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(getAppUrl()).toBe("https://app.example.com");
  });

  it("uses VERCEL_URL when NEXT_PUBLIC_APP_URL is unset (preview)", () => {
    process.env.VERCEL_ENV = "preview";
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.VERCEL_URL = "camp-abc123.vercel.app";
    expect(getAppUrl()).toBe("https://camp-abc123.vercel.app");
  });

  it("returns empty when no env is set", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_ENV;
    expect(getAppUrl()).toBe("");
  });
});
