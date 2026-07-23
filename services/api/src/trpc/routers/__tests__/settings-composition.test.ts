import { describe, expect, it } from "vitest";

import { settingsRouter } from "../settings";

// Guards the PLA-916 split: the settings router must still compose every sub-router
// after schedulingRouter was extracted into ./settings-scheduling. A missing
// namespace or dropped procedure changes the public tRPC API and fails here.
const EXPECTED_SUBROUTERS = [
  "auth",
  "branding",
  "cron",
  "dates",
  "discounts",
  "fees",
  "givebutterWidgets",
  "googleData",
  "integrations",
  "pricing",
  "scheduling",
  "services",
  "teams",
  "years",
].sort();

// The full set of scheduling procedures. Asserting the exact set (not just "some
// exist") catches an accidental drop/rename of any one of them after the split.
const EXPECTED_SCHEDULING_PROCEDURES = [
  "scheduling.addOverride",
  "scheduling.deleteAvailability",
  "scheduling.deleteOverride",
  "scheduling.updateAvailability",
  "scheduling.updateSchedulingType",
].sort();

function settingsDef() {
  return (
    settingsRouter as unknown as { _def: { record: Record<string, unknown>; procedures: Record<string, unknown> } }
  )._def;
}

describe("settingsRouter composition (PLA-916)", () => {
  it("composes all sub-routers after extracting scheduling", () => {
    expect(Object.keys(settingsDef().record).sort()).toEqual(EXPECTED_SUBROUTERS);
  });

  it("exposes exactly the expected scheduling procedures under the scheduling namespace", () => {
    const scheduling = Object.keys(settingsDef().procedures)
      .filter((k) => k.startsWith("scheduling."))
      .sort();
    expect(scheduling).toEqual(EXPECTED_SCHEDULING_PROCEDURES);
  });
});
