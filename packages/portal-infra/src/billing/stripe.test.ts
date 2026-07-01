import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const originalEnv = process.env;

beforeEach(() => {
  process.env = { ...originalEnv };
  vi.resetModules();
});

afterEach(() => {
  process.env = originalEnv;
});

describe("getStripe", () => {
  it("throws when STRIPE_SECRET_KEY is unset", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const { getStripe } = await import("./stripe");
    expect(() => getStripe()).toThrow("STRIPE_SECRET_KEY is not set");
  });

  it("constructs a memoized client when the key is set", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    const { getStripe } = await import("./stripe");
    const a = getStripe();
    const b = getStripe();
    expect(a).toBe(b);
  });
});
