import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildAdminShelterOperations, toAdminShelterData } from "./shelters-admin";

describe("admin shelters facade", () => {
  it("maps UI dimensions, power fields and explicit nulls to API data", () => {
    expect(
      toAdminShelterData({ shelter_type: "rv", rv_amperage: 30, rv_length_ft: 20, name: null, needs_power: true }),
    ).toMatchObject({
      shelterType: "rv",
      maxOccupants: 1,
      rvAmperage: 30,
      rvLengthFt: 20,
      name: null,
      needsPower: true,
    });
    expect(toAdminShelterData({ rv_amperage: null })).toMatchObject({ rvAmperage: null });
  });

  it("forwards force assignment and preserves fee recalculation response", async () => {
    const adminOperation = vi.fn().mockResolvedValue({ success: true, feesRecalculated: true });
    const domain = buildAdminShelterOperations(
      () => ({ shelters: { adminOperation } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.adminOperation({
      action: "assign",
      shelterId: "shelter-1",
      userId: "member-1",
      forceOverCapacity: true,
    });
    expect(adminOperation).toHaveBeenCalledWith({
      action: "assign",
      shelterId: "shelter-1",
      userId: "member-1",
      forceOverCapacity: true,
    });
    await expect(
      domain.adminOperation({ action: "update", shelterId: "shelter-1", data: { rvAmperage: null } }),
    ).resolves.toEqual({ success: true, feesRecalculated: true });
  });
});
