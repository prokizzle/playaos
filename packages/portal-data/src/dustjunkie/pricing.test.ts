import { describe, expect, it } from "vitest";

import {
  computeCheckoutTotals,
  DEFAULT_SECURITY_DEPOSIT,
  rentalPriceForType,
  securityDepositForType,
  transportFeeForDelivery,
} from "./pricing";

describe("securityDepositForType", () => {
  it("returns the known deposit for each bike type", () => {
    expect(securityDepositForType("ebike")).toBe(300);
    expect(securityDepositForType("pedal_bike")).toBe(50);
    expect(securityDepositForType("premium_2_seater")).toBe(600);
    expect(securityDepositForType("premium_chopper")).toBe(600);
    expect(securityDepositForType("folding_electric")).toBe(400);
    expect(securityDepositForType("e_trike")).toBe(500);
  });

  it("falls back to the default deposit for an unknown type", () => {
    expect(securityDepositForType("mystery_bike")).toBe(DEFAULT_SECURITY_DEPOSIT);
  });
});

describe("rentalPriceForType", () => {
  it("returns DustJunkie's fallback rental price for known bike types", () => {
    expect(rentalPriceForType("ebike")).toBe(599.99);
    expect(rentalPriceForType("pedal_bike")).toBe(170);
    expect(rentalPriceForType("folding_electric")).toBe(999);
  });

  it("returns null for unknown bike types", () => {
    expect(rentalPriceForType("mystery_bike")).toBeNull();
  });
});

describe("transportFeeForDelivery", () => {
  it("charges the flat fee only for camp delivery", () => {
    expect(transportFeeForDelivery("camp_delivery")).toBe(39.99);
    expect(transportFeeForDelivery("individual_pickup")).toBe(0);
  });
});

describe("computeCheckoutTotals", () => {
  it("sums price + deposit + delivery for camp delivery", () => {
    expect(computeCheckoutTotals(599.99, "ebike", "camp_delivery")).toEqual({
      bikePrice: 599.99,
      securityDeposit: 300,
      transportFee: 39.99,
      total: 939.98,
    });
  });

  it("omits the transport fee for individual pickup", () => {
    expect(computeCheckoutTotals(170, "pedal_bike", "individual_pickup")).toEqual({
      bikePrice: 170,
      securityDeposit: 50,
      transportFee: 0,
      total: 220,
    });
  });
});
