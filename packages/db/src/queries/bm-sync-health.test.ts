import { describe, expect, it } from "vitest";

import { isAlertableBmSyncState } from "./bm-sync-health";

describe("isAlertableBmSyncState", () => {
  it("alerts on operational failures and staleness", () => {
    expect(isAlertableBmSyncState("never_configured")).toBe(true);
    expect(isAlertableBmSyncState("sync_failing")).toBe(true);
    expect(isAlertableBmSyncState("stale")).toBe(true);
    expect(isAlertableBmSyncState("never_run")).toBe(true);
  });

  it("does not alert on healthy or benign empty upstream", () => {
    expect(isAlertableBmSyncState("ok")).toBe(false);
    // Sparse year — sync succeeded but BM returned zero rows (PLA-993).
    expect(isAlertableBmSyncState("no_upstream_data")).toBe(false);
  });
});
