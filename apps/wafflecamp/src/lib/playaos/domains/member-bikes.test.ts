import { ApiClientError, type PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { logError } from "@/lib/errors/logger";

import { buildMemberBikesDomain } from "./member-bikes";

function setup() {
  const methods = {
    memberStatus: vi.fn(),
    reserveForMember: vi.fn(),
    cancelRental: vi.fn(),
    catalog: vi.fn().mockResolvedValue({ items: [] }),
    reservations: vi.fn().mockResolvedValue({ items: [] }),
    waiver: vi.fn().mockResolvedValue({ text: "waiver", checkboxes: ["agree"] }),
    requestReservation: vi.fn(),
  };
  const domain = buildMemberBikesDomain(() => ({ bikes: methods, bikeRentals: methods }) as unknown as PlayaOSClient);
  return { domain, methods };
}
describe("member bike facade", () => {
  it("treats the camp's disabled integration as unavailable without logging three errors", async () => {
    vi.mocked(logError).mockClear();
    const { domain, methods } = setup();
    const disabled = new ApiClientError(403, "FORBIDDEN", "DustJunkie bike rentals are not enabled for this camp");
    methods.catalog.mockRejectedValue(disabled);
    methods.reservations.mockRejectedValue(disabled);
    methods.waiver.mockRejectedValue(disabled);
    const result = await domain.getVendorPage("acting-profile");
    expect(result.disabled).toBe(true);
    expect(result.catalog).toEqual([]);
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    new ApiClientError(403, "FORBIDDEN", "Insufficient scope"),
    new ApiClientError(502, "UNKNOWN", "DustJunkie is unavailable"),
  ])("preserves failures that do not mean the integration is disabled: %s", async (error) => {
    vi.mocked(logError).mockClear();
    const { domain, methods } = setup();
    methods.catalog.mockRejectedValue(error);
    const result = await domain.getVendorPage("acting-profile");
    expect(result.disabled).toBe(false);
    expect(result.catalogError).toBe(true);
    expect(logError).toHaveBeenCalledWith(error, { action: "member-bikes.vendor-page" });
  });
  it("pins vendor reservations to acting profile, including camp admins", async () => {
    const { domain, methods } = setup();
    await domain.getVendorPage("acting-profile");
    expect(methods.reservations).toHaveBeenCalledWith({ memberId: "acting-profile" });
  });
  it("hides booking choices if authoritative waiver cannot load", async () => {
    const { domain, methods } = setup();
    methods.catalog.mockResolvedValue({
      items: [{ model: "Bike", bikeType: "pedal", price: 50, deposit: 100, totalCount: 3, ready: 1 }],
    });
    methods.waiver.mockRejectedValue(new Error("offline"));
    const result = await domain.getVendorPage("acting-profile");
    expect(result.catalog).toEqual([]);
    expect(result.catalogError).toBe(true);
    expect(result.reservationsError).toBe(false);
  });
  it("uses session-scoped fleet endpoints without member identity input", async () => {
    const { domain, methods } = setup();
    await domain.getFleetStatus(2027);
    await domain.reserveFleet("type-id", 2027);
    await domain.cancelFleet("rental-id");
    expect(methods.memberStatus).toHaveBeenCalledWith({ year: 2027 });
    expect(methods.reserveForMember).toHaveBeenCalledWith({ bikeTypeId: "type-id", year: 2027 });
    expect(methods.cancelRental).toHaveBeenCalledWith("rental-id");
  });
});
