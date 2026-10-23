import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildDevicesDomain } from "./devices";

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => {
    throw new Error("Legacy database touched");
  }),
}));

describe("devices REST", () => {
  it("uses member-scoped endpoints, never sends legacy user id", async () => {
    const members = {
      listDevices: vi.fn().mockResolvedValue([]),
      registerDevice: vi.fn().mockResolvedValue({ id: "device", registered: true }),
      deleteDevice: vi.fn().mockResolvedValue({ unregistered: true }),
    };
    const domain = buildDevicesDomain(() => ({ members }) as unknown as PlayaOSClient, "playaos");
    expect(await domain.list("legacy-id")).toEqual([]);
    expect(await domain.register("legacy-id", { token: "push", platform: "ios", environment: "sandbox" })).toEqual({
      id: "device",
      registered: true,
    });
    expect(await domain.unregister("legacy-id", "push")).toEqual({ unregistered: true });
    expect(members.listDevices).toHaveBeenCalledWith();
    expect(members.registerDevice).toHaveBeenCalledWith({ token: "push", platform: "ios", environment: "sandbox" });
    expect(members.deleteDevice).toHaveBeenCalledWith({ token: "push" });
  });
  it("propagates API rejection without falling back to legacy", async () => {
    const error = new Error("Forbidden");
    const domain = buildDevicesDomain(
      () => ({ members: { registerDevice: vi.fn().mockRejectedValue(error) } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(
      domain.register("member", { token: "push", platform: "android", environment: "production" }),
    ).rejects.toBe(error);
  });
});
