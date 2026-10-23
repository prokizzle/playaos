import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildPreferencesDomain } from "./preferences";

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => {
    throw new Error("Legacy database touched");
  }),
}));

describe("preferences REST", () => {
  it("preserves fifth flag and sends partial patch unchanged for atomic server merge", async () => {
    const members = {
      getPreferences: vi
        .fn()
        .mockResolvedValue({ emailMarketingOptIn: true, adminNotifications: { shiftCoverageAlerts: true } }),
      updatePreferences: vi.fn().mockResolvedValue({}),
    };
    const domain = buildPreferencesDomain(() => ({ members }) as unknown as PlayaOSClient, "playaos");
    expect(await domain.get("legacy-id")).toEqual({
      emailMarketingOptIn: true,
      adminNotifications: {
        applications: true,
        payments: true,
        shifts: true,
        logistics: false,
        shiftCoverageAlerts: true,
      },
    });
    const patch = { emailMarketingOptIn: false, adminNotifications: { shifts: false } };
    await domain.update("legacy-id", patch);
    expect(members.updatePreferences).toHaveBeenCalledWith(patch);
  });
  it("does not expose admin preferences when endpoint omits them", async () => {
    const domain = buildPreferencesDomain(
      () =>
        ({
          members: {
            getPreferences: vi.fn().mockResolvedValue({ emailMarketingOptIn: false }),
          },
        }) as unknown as PlayaOSClient,
      "playaos",
    );
    expect(await domain.get("member")).toEqual({ emailMarketingOptIn: false });
  });
  it("propagates rejection without writing legacy data", async () => {
    const error = new Error("Forbidden");
    const domain = buildPreferencesDomain(
      () =>
        ({
          members: {
            updatePreferences: vi.fn().mockRejectedValue(error),
          },
        }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.update("member", { emailMarketingOptIn: true })).rejects.toBe(error);
  });
});
