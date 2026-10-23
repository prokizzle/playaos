import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildAdminBikeOperations } from "./bikes-admin";

describe("admin bikes facade", () => {
  it.each([
    { action: "checkout", rentalId: "rental", bikeInventoryId: "bike" },
    { action: "return", rentalId: "rental", depositStatus: "forfeited", damageNotes: "Broken lock" },
    { action: "mark_paid", rentalId: "rental", confirmationNumber: "REF" },
    { action: "bike_status", bikeId: "bike", status: "maintenance" },
    { action: "rental_status", rentalId: "rental", status: "cancelled" },
    { action: "add", bikeId: "W1", typeId: "type", notes: "Blue" },
    { action: "nudge_interest" },
    { action: "booking_link", memberId: "member" },
  ] as const)("forwards $action as one authenticated operation", async (input) => {
    const adminOperation = vi.fn().mockResolvedValue({ success: true });
    const domain = buildAdminBikeOperations(
      () => ({ bikes: { adminOperation } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.adminOperation(input)).resolves.toEqual({ success: true });
    expect(adminOperation).toHaveBeenCalledWith(input);
  });
  it("never retries a failed operation through the legacy backend", async () => {
    const adminOperation = vi.fn().mockRejectedValue(new Error("Unavailable"));
    const domain = buildAdminBikeOperations(
      () => ({ bikes: { adminOperation } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.adminOperation({ action: "nudge_interest" })).rejects.toThrow("Unavailable");
    expect(adminOperation).toHaveBeenCalledTimes(1);
  });
});
