import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { planToPriceId, priceIdToPlan } from "./plans";

const originalEnv = process.env;

beforeEach(() => {
  process.env = { ...originalEnv };
});

afterEach(() => {
  process.env = originalEnv;
});

describe("planToPriceId", () => {
  it("resolves the configured price for a tier + interval", () => {
    process.env.STRIPE_PRICE_CAMP_MONTHLY = "price_camp_m";
    process.env.STRIPE_PRICE_NETWORK_ANNUAL = "price_net_a";
    expect(planToPriceId("camp", "monthly")).toBe("price_camp_m");
    expect(planToPriceId("network", "annual")).toBe("price_net_a");
  });

  it("throws when the price env var is unset", () => {
    delete process.env.STRIPE_PRICE_CAMP_ANNUAL;
    expect(() => planToPriceId("camp", "annual")).toThrow("STRIPE_PRICE_CAMP_ANNUAL");
  });
});

describe("priceIdToPlan", () => {
  it("reverse-maps a known price to its tier (any interval)", () => {
    process.env.STRIPE_PRICE_CAMP_MONTHLY = "price_camp_m";
    process.env.STRIPE_PRICE_NETWORK_ANNUAL = "price_net_a";
    expect(priceIdToPlan("price_camp_m")).toBe("camp");
    expect(priceIdToPlan("price_net_a")).toBe("network");
  });

  it("returns null for an unknown price", () => {
    process.env.STRIPE_PRICE_CAMP_MONTHLY = "price_camp_m";
    expect(priceIdToPlan("price_unknown")).toBeNull();
  });

  it("does not match against unset price env vars", () => {
    delete process.env.STRIPE_PRICE_CAMP_MONTHLY;
    delete process.env.STRIPE_PRICE_CAMP_ANNUAL;
    delete process.env.STRIPE_PRICE_NETWORK_MONTHLY;
    delete process.env.STRIPE_PRICE_NETWORK_ANNUAL;
    expect(priceIdToPlan("")).toBeNull();
  });
});
