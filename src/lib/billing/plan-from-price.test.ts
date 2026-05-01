import { afterEach, describe, expect, it, vi } from "vitest";

import { planFromPriceId } from "./plan-from-price";

describe("planFromPriceId", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("maps camp monthly + annual to 'camp'", () => {
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_m");
    vi.stubEnv("STRIPE_PRICE_CAMP_ANNUAL", "price_camp_a");
    expect(planFromPriceId("price_camp_m")).toBe("camp");
    expect(planFromPriceId("price_camp_a")).toBe("camp");
  });

  it("maps network monthly + annual to 'network'", () => {
    vi.stubEnv("STRIPE_PRICE_NETWORK_MONTHLY", "price_net_m");
    vi.stubEnv("STRIPE_PRICE_NETWORK_ANNUAL", "price_net_a");
    expect(planFromPriceId("price_net_m")).toBe("network");
    expect(planFromPriceId("price_net_a")).toBe("network");
  });

  it("returns null for unknown price IDs", () => {
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_m");
    expect(planFromPriceId("price_mystery")).toBeNull();
  });

  it("returns null when env vars are unset", () => {
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "");
    vi.stubEnv("STRIPE_PRICE_CAMP_ANNUAL", "");
    vi.stubEnv("STRIPE_PRICE_NETWORK_MONTHLY", "");
    vi.stubEnv("STRIPE_PRICE_NETWORK_ANNUAL", "");
    expect(planFromPriceId("price_anything")).toBeNull();
  });

  it("re-evaluates env on each call (no module-load caching)", () => {
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_v1");
    expect(planFromPriceId("price_v1")).toBe("camp");
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_v2");
    expect(planFromPriceId("price_v1")).toBeNull();
    expect(planFromPriceId("price_v2")).toBe("camp");
  });
});
