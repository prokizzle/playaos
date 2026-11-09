import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockOrgFindFirst, mockEventFindFirst } = vi.hoisted(() => ({
  mockOrgFindFirst: vi.fn(),
  mockEventFindFirst: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { organizations: { findFirst: mockOrgFindFirst }, events: { findFirst: mockEventFindFirst } },
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  organizations: { id: "organizations.id" },
  events: { id: "events.id", orgId: "events.orgId" },
}));
vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
}));

import { getEffectiveEventFeatures, resolveEffectiveEventFeatures } from "./event-features";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  mockOrgFindFirst.mockReset();
  mockEventFindFirst.mockReset();
});

describe("resolveEffectiveEventFeatures", () => {
  it("turns camp-only modules and playa resources off for a nonprofit org", () => {
    const features = resolveEffectiveEventFeatures({ preset: "nonprofit", features: {} }, null);
    expect(features).toMatchObject({
      ShiftScheduling: true,
      DuesPayments: true,
      ApplicationWorkflow: true,
      ShelterManagement: false,
      KitchenManagement: false,
      Packing: false,
      PlayaResources: false,
    });
  });

  it("keeps packing and playa resources on for a camp that predates the flags", () => {
    // Production camps store explicit flags for older features only; the new ones are absent.
    const camp = { preset: "theme_camp", features: { BikeRentals: false, CrewManagement: false } };
    expect(resolveEffectiveEventFeatures(camp, null)).toMatchObject({
      ShelterManagement: true,
      Packing: true,
      PlayaResources: true,
      BikeRentals: false,
    });
  });

  it("keeps bike rentals for a camp that turned them on, when its event has no preset (playa-0i3qp.11.21)", () => {
    // wafflecamp in production: theme_camp, BikeRentals true, every event preset NULL, overrides {}.
    const camp = { preset: "theme_camp", features: { BikeRentals: true } };
    expect(resolveEffectiveEventFeatures(camp, { preset: null, featureOverrides: {} }).BikeRentals).toBe(true);
    expect(resolveEffectiveEventFeatures(camp, null).BikeRentals).toBe(true);
  });

  it("lets a known event preset decide bike rentals when the event sets no override", () => {
    // Every preset defaults BikeRentals off; the org flag is an upper bound, not a floor.
    const camp = { preset: "theme_camp", features: { BikeRentals: true } };
    const presetEvent = { preset: "theme_camp", featureOverrides: {} };
    expect(resolveEffectiveEventFeatures(camp, presetEvent).BikeRentals).toBe(false);
    const overridden = { preset: "theme_camp", featureOverrides: { BikeRentals: true } };
    expect(resolveEffectiveEventFeatures(camp, overridden).BikeRentals).toBe(true);
  });

  it("enables everything for a legacy org with no preset", () => {
    const features = resolveEffectiveEventFeatures({ preset: null, features: null }, null);
    expect(Object.values(features).every(Boolean)).toBe(true);
  });

  it("lets an event narrow the org but never re-enable what the org turned off", () => {
    const org = { preset: "theme_camp", features: { KitchenManagement: false } };
    const event = { preset: null, featureOverrides: { ShiftScheduling: false, KitchenManagement: true } };
    expect(resolveEffectiveEventFeatures(org, event)).toMatchObject({
      ShiftScheduling: false,
      KitchenManagement: false,
      ShelterManagement: true,
    });
  });

  it("applies a nonprofit event preset inside a camp org", () => {
    const features = resolveEffectiveEventFeatures(
      { preset: "theme_camp", features: {} },
      { preset: "nonprofit", featureOverrides: {} },
    );
    expect(features).toMatchObject({ ShelterManagement: false, Packing: false, ShiftScheduling: true });
  });
});

describe("getEffectiveEventFeatures", () => {
  it("resolves the org alone without reading an event when none is selected", async () => {
    mockOrgFindFirst.mockResolvedValue({ preset: "nonprofit", features: {} });
    const features = await getEffectiveEventFeatures(ORG_ID, undefined);
    expect(features?.Packing).toBe(false);
    expect(mockEventFindFirst).not.toHaveBeenCalled();
  });

  it("scopes the event read to the org and intersects its overrides", async () => {
    mockOrgFindFirst.mockResolvedValue({ preset: "theme_camp", features: {} });
    mockEventFindFirst.mockResolvedValue({ preset: null, featureOverrides: { Packing: false } });
    const features = await getEffectiveEventFeatures(ORG_ID, EVENT_ID);
    expect(features).toMatchObject({ Packing: false, ShelterManagement: true });
    expect(JSON.stringify(mockEventFindFirst.mock.calls[0][0].where)).toBe(
      JSON.stringify({
        op: "and",
        a: [
          { op: "eq", a: ["events.orgId", ORG_ID] },
          { op: "eq", a: ["events.id", EVENT_ID] },
        ],
      }),
    );
  });

  it.each([
    ["the org is missing", undefined, { preset: null, featureOverrides: {} }],
    ["the event is not the org's", { preset: "theme_camp", features: {} }, undefined],
  ])("returns null when %s", async (_label, org, event) => {
    mockOrgFindFirst.mockResolvedValue(org);
    mockEventFindFirst.mockResolvedValue(event);
    await expect(getEffectiveEventFeatures(ORG_ID, EVENT_ID)).resolves.toBeNull();
  });
});
