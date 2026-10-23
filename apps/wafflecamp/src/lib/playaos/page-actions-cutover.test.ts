// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const legacy = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("LEGACY_PATH");
  }),
);
vi.mock("@/lib/supabase/server", () => ({ createClient: legacy, createServiceClient: legacy }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/errors/helpers", async (original) => ({
  ...(await original<typeof import("@/lib/errors/helpers")>()),
  requireAuth: legacy,
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn(), logWarning: vi.fn() }));
describe("linked-out actions cannot access the legacy database", () => {
  it("refuses offline packets with the portal destination", async () => {
    const actions = await import("@/app/(portal)/admin/bookkeeping/exports/actions");
    for (const call of [
      actions.exportMasterPacket,
      actions.exportKitchenPacket,
      actions.exportInfrastructurePacket,
      actions.exportAllPackets,
    ]) {
      await expect(call()).rejects.toThrow(/\/admin\/export/);
    }
    expect(legacy).not.toHaveBeenCalled();
  });
  it("refuses travel nudges with the portal destination", async () => {
    const actions = await import("@/app/(portal)/admin/logistics/unsure-dates/actions");
    await expect(actions.getUnsureDateMembers()).rejects.toThrow(/\/admin\/logistics\/unsure-dates/);
    for (const result of [await actions.sendDateNudge("member"), await actions.sendBulkDateNudges(["member"])]) {
      expect(result).toMatchObject({ success: false });
    }
    expect(legacy).not.toHaveBeenCalled();
  });
});
