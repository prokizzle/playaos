import { describe, expect, it, vi } from "vitest";

const logger = vi.hoisted(() => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@playa-os/db/schema", () => ({
  transactionReconciliationSkipped: { orgId: "trs.orgId", markerKey: "trs.markerKey" },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => logger);

import { flagUnresolvedAttribution, UNRESOLVED_ATTRIBUTION_REASON } from "./event-attribution";

describe("flagUnresolvedAttribution", () => {
  it("upserts one marker per payment and alerts an admin", async () => {
    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    const tx = { insert: vi.fn(() => ({ values })) };

    await flagUnresolvedAttribution(tx as never, { orgId: "org-1", paymentId: "payment-1", campaignId: "camp-x" });

    expect(values).toHaveBeenCalledWith({
      orgId: "org-1",
      markerKey: "event-attribution:payment-1",
      reason: UNRESOLVED_ATTRIBUTION_REASON,
    });
    expect(onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ target: ["trs.orgId", "trs.markerKey"] }),
    );
    expect(logger.logWarning).toHaveBeenCalledTimes(1);
    expect(logger.logError).toHaveBeenCalledTimes(1);
  });
});
