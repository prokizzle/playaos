import { describe, expect, it } from "vitest";

import { type DustjunkieBike, getBookableCatalog } from "./bikes";

const bike = (overrides: Partial<DustjunkieBike> = {}): DustjunkieBike => ({
  id: `id-${Math.round(overrides.rental_price ?? 0)}-${overrides.bike_id ?? ""}`,
  bike_id: "PB-001",
  bike_type: "pedal_bike",
  model: "Single Speed Cruiser",
  rental_price: 170,
  status: "Ready to Ride",
  camp_id: null,
  active: true,
  frame_style: null,
  ...overrides,
});

describe("getBookableCatalog", () => {
  it("returns DustJunkie's fixed catalog options with official availability by bike_type", () => {
    const catalog = getBookableCatalog([
      bike({ bike_id: "PB-001", status: "Ready to Ride" }),
      bike({ bike_id: "PB-002", status: "Checked Out" }),
      bike({ bike_id: "EB-001", bike_type: "ebike", model: "Classic Cruiser", rental_price: 599.99 }),
    ]);

    expect(catalog.map((c) => c.model)).toEqual([
      "Premium 2 Seater Playa Cruiser",
      "Premium Playa Chopper",
      "Ultimate Playa E-Trike",
      "Premium Easy Step-Through E-Bike",
      "Classic Electric Playa Cruiser (Standard Frame)",
      "Classic Electric Playa Cruiser (Step-Through Frame)",
      "Single Speed Cruiser (Aluminum)",
      "Step-Thru Playa Cruiser (Aluminum)",
    ]);

    const pedal = catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)");
    expect(pedal).toMatchObject({ bikeType: "pedal_bike", price: 170, deposit: 50, total: 2, ready: 1 });
    const pedalStepThrough = catalog.find((c) => c.model === "Step-Thru Playa Cruiser (Aluminum)");
    expect(pedalStepThrough).toMatchObject({ bikeType: "pedal_bike", price: 170, deposit: 50, total: 2, ready: 1 });

    const ebike = catalog.find((c) => c.model === "Classic Electric Playa Cruiser (Standard Frame)");
    expect(ebike).toMatchObject({ bikeType: "ebike", price: 599.99, deposit: 300, total: 1, ready: 1 });
    const ebikeStepThrough = catalog.find((c) => c.model === "Classic Electric Playa Cruiser (Step-Through Frame)");
    expect(ebikeStepThrough).toMatchObject({ bikeType: "ebike", price: 599.99, deposit: 300, total: 1, ready: 1 });

    const premium = catalog.find((c) => c.model === "Premium Playa Chopper");
    expect(premium).toMatchObject({ bikeType: "premium_chopper", price: 999, deposit: 600, total: 0, ready: 0 });
  });

  it("does not split availability by row model or frame; DustJunkie shares counts by bike_type", () => {
    const catalog = getBookableCatalog([
      bike({ bike_id: "EB-001", bike_type: "ebike", model: "Classic Playa Cruiser", rental_price: 599.99 }),
      bike({
        bike_id: "EB-002",
        bike_type: "ebike",
        model: "Classic Playa Cruiser (Step-Through Frame)",
        rental_price: 599.99,
      }),
    ]);
    const ebikeOptions = catalog.filter((c) => c.bikeType === "ebike");
    expect(ebikeOptions).toHaveLength(2);
    expect(ebikeOptions.every((c) => c.ready === 2 && c.total === 2 && c.deposit === 300)).toBe(true);
  });

  it("matches DustJunkie's official availability filter: active, ready, delivery pool, and type", () => {
    const catalog = getBookableCatalog([
      bike({ bike_id: "X1", camp_id: "other-camp" }), // official page does not exclude camp_id
      bike({ bike_id: "X2", active: false }), // retired
      bike({ bike_id: "X3", bike_type: "mystery_bike", rental_price: null }), // unknown price
      bike({ bike_id: "TEST", bike_type: "test_item", model: "Test", rental_price: 1 }), // internal test
      bike({ bike_id: "PB-009" }), // the only bookable one
    ]);
    const pedal = catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)");
    expect(pedal).toMatchObject({ total: 2, ready: 2 });
    expect(catalog.some((c) => c.bikeType === "test_item")).toBe(false);
  });

  it("uses the lowest row price when present and otherwise falls back to DustJunkie's configured price", () => {
    const catalog = getBookableCatalog([
      bike({ bike_id: "TS-001", bike_type: "premium_2_seater", model: "2 Seater", rental_price: 1299 }),
      bike({ bike_id: "PB-001", rental_price: 200 }),
      bike({ bike_id: "PB-002", rental_price: 170 }),
    ]);
    expect(catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)")?.price).toBe(170);
    expect(catalog.find((c) => c.model === "Premium 2 Seater Playa Cruiser")).toMatchObject({
      price: 1299,
      deposit: 600,
    });
    expect(catalog.find((c) => c.model === "Premium Playa Chopper")).toMatchObject({
      price: 999,
      ready: 0,
    });
  });

  it("uses DustJunkie's fallback prices when live Bike rows omit rental_price", () => {
    const catalog = getBookableCatalog([
      bike({ bike_id: "PB-001", rental_price: null, model: null, frame_style: "standard" }),
      bike({ bike_id: "PB-002", rental_price: null, model: null, frame_style: "step_through" }),
      bike({ bike_id: "EB-001", bike_type: "ebike", rental_price: null, model: null, frame_style: "step_through" }),
    ]);

    expect(catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)")).toMatchObject({
      bikeType: "pedal_bike",
      price: 170,
      ready: 2,
    });
    expect(catalog.find((c) => c.model === "Step-Thru Playa Cruiser (Aluminum)")).toMatchObject({
      bikeType: "pedal_bike",
      price: 170,
      ready: 2,
    });
    expect(catalog.find((c) => c.model === "Classic Electric Playa Cruiser (Step-Through Frame)")).toMatchObject({
      bikeType: "ebike",
      price: 599.99,
      ready: 1,
    });
  });

  it("filters availability to the selected DustJunkie delivery pool", () => {
    const catalog = getBookableCatalog([
      bike({ bike_id: "PB-001", inventory_pool: "camp_delivery" }),
      bike({ bike_id: "PB-002", inventory_pool: "individual_pickup" }),
      bike({ bike_id: "PB-003", inventory_pool: "both" }),
      bike({ bike_id: "PB-004", inventory_pool: null }),
    ]);

    expect(catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)")).toMatchObject({ total: 3, ready: 3 });
  });
});
