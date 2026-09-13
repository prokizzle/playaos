import { afterEach, describe, expect, it, vi } from "vitest";

import { type DustjunkieBike, getBookableCatalog, getDustjunkieCatalog } from "./bikes";
import { DustjunkieResponseError } from "./errors";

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
    expect(pedal).toMatchObject({ bikeType: "pedal_bike", price: 170, deposit: 50, totalCount: 2, ready: 1 });
    const pedalStepThrough = catalog.find((c) => c.model === "Step-Thru Playa Cruiser (Aluminum)");
    expect(pedalStepThrough).toMatchObject({
      bikeType: "pedal_bike",
      price: 170,
      deposit: 50,
      totalCount: 2,
      ready: 1,
    });

    const ebike = catalog.find((c) => c.model === "Classic Electric Playa Cruiser (Standard Frame)");
    expect(ebike).toMatchObject({ bikeType: "ebike", price: 599.99, deposit: 300, totalCount: 1, ready: 1 });
    const ebikeStepThrough = catalog.find((c) => c.model === "Classic Electric Playa Cruiser (Step-Through Frame)");
    expect(ebikeStepThrough).toMatchObject({ bikeType: "ebike", price: 599.99, deposit: 300, totalCount: 1, ready: 1 });

    const premium = catalog.find((c) => c.model === "Premium Playa Chopper");
    expect(premium).toMatchObject({ bikeType: "premium_chopper", price: 999, deposit: 600, totalCount: 0, ready: 0 });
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
    expect(ebikeOptions.every((c) => c.ready === 2 && c.totalCount === 2 && c.deposit === 300)).toBe(true);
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
    expect(pedal).toMatchObject({ totalCount: 2, ready: 2 });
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

    expect(catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)")).toMatchObject({
      totalCount: 3,
      ready: 3,
    });
  });

  it("adds frame preference, transport fee and estimated total for the requested delivery mode", () => {
    const delivered = getBookableCatalog([bike({ bike_id: "EB-001", bike_type: "ebike", rental_price: 599.99 })]);
    expect(delivered.find((c) => c.model === "Classic Electric Playa Cruiser (Standard Frame)")).toMatchObject({
      framePreference: "standard",
      price: 599.99,
      deposit: 300,
      transportFee: 39.99,
      estimatedTotal: 939.98,
    });
    expect(delivered.find((c) => c.model === "Classic Electric Playa Cruiser (Step-Through Frame)")).toMatchObject({
      framePreference: "step-through",
    });
    expect(delivered.find((c) => c.model === "Premium Easy Step-Through E-Bike")?.framePreference).toBe("step-through");

    const pickup = getBookableCatalog([bike({ bike_id: "PB-001" })], "individual_pickup");
    expect(pickup.find((c) => c.model === "Single Speed Cruiser (Aluminum)")).toMatchObject({
      framePreference: "standard",
      transportFee: 0,
      estimatedTotal: 220,
    });
    expect(pickup.find((c) => c.model === "Step-Thru Playa Cruiser (Aluminum)")?.framePreference).toBe("step-through");
  });
});

describe("getDustjunkieCatalog", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches the configured app's Bike entity and aggregates it", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify([bike({ bike_id: "PB-001" })]), { status: 200 }));

    const catalog = await getDustjunkieCatalog({ appId: "app1" }, "individual_pickup");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://dustjunkie.app/api/apps/app1/entities/Bike?sort=bike_id&limit=1000",
    );
    expect(catalog.find((c) => c.model === "Single Speed Cruiser (Aluminum)")).toMatchObject({
      totalCount: 1,
      ready: 1,
      transportFee: 0,
    });
  });

  it("maps a Bike schema mismatch to DustjunkieResponseError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify([{ id: 7 }]), { status: 200 }));
    const err = await getDustjunkieCatalog({ appId: "app1" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieResponseError);
    expect((err as Error).message).toBe("DustJunkie returned an unexpected Bike response");
  });
});
