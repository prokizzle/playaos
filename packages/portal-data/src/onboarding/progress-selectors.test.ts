import { describe, expect, it } from "vitest";

import {
  buildCompletionMap,
  selectCompletedOnboardingItems,
  selectOnboardingItemsForPreset,
} from "./progress-selectors";

describe("progress selectors", () => {
  it("filters onboarding items by preset exclusions", () => {
    const items = [
      { id: "keep", label: "Keep", description: "", href: "/", excludePresets: [] },
      { id: "skip", label: "Skip", description: "", href: "/", excludePresets: ["lite"] },
    ];

    expect(selectOnboardingItemsForPreset(items, "lite").map((item) => item.id)).toEqual(["keep"]);
  });

  it("builds completion flags from counts", () => {
    expect(
      buildCompletionMap({
        adminCount: 2,
        feeCount: 1,
        givebutterCount: 0,
        shiftTypeCount: 1,
        docCount: 0,
      }),
    ).toMatchObject({
      invite_team: true,
      setup_fees: true,
      connect_givebutter: false,
      create_shifts: true,
      add_document: false,
    });
  });

  it("applies completion flags to item definitions", () => {
    expect(
      selectCompletedOnboardingItems([{ id: "invite_team", label: "Invite", description: "", href: "/" }], {
        invite_team: true,
      }),
    ).toEqual([{ id: "invite_team", label: "Invite", description: "", href: "/", completed: true }]);
  });
});
