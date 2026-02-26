import { afterEach, describe, expect, it } from "vitest";

import { getAppUrl } from "./app-url";

describe("getAppUrl", () => {
  const ORIGINAL_ENV = process.env;

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns production URL when VERCEL_ENV is production and NEXT_PUBLIC_APP_URL is localhost", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    expect(getAppUrl()).toBe("https://app.wafflecamp.com");
  });

  it("returns production URL when VERCEL_ENV is production and NEXT_PUBLIC_APP_URL is unset", () => {
    process.env.VERCEL_ENV = "production";
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(getAppUrl()).toBe("https://app.wafflecamp.com");
  });

  it("uses NEXT_PUBLIC_APP_URL when set to a real domain in production", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://app.wafflecamp.com";
    expect(getAppUrl()).toBe("https://app.wafflecamp.com");
  });

  it("uses VERCEL_URL when NEXT_PUBLIC_APP_URL is unset (preview)", () => {
    process.env.VERCEL_ENV = "preview";
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.VERCEL_URL = "waffles-abc123.vercel.app";
    expect(getAppUrl()).toBe("https://waffles-abc123.vercel.app");
  });

  it("returns production URL when no env is set", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_ENV;
    expect(getAppUrl()).toBe("https://app.wafflecamp.com");
  });
});
