import { describe, expect, it } from "vitest";

import {
  buildPendingRequestSummary,
  buildRvShelterPayload,
  computeAvailableMateSearchResults,
  deriveRvPayerDescription,
  deriveShelterWizardView,
  formatOccupantCount,
} from "./shelter-wizard.selectors";

describe("shelter wizard selectors", () => {
  it("builds rv payload from form state", () => {
    expect(
      buildRvShelterPayload({
        name: "Road House",
        rvLengthFt: 30,
        rvAmperage: 50,
        maxOccupants: 3,
        rvPayerIsSelf: false,
        rvDuesPayerId: "payer-1",
        mateIds: ["m1", "m2"],
        hasSpaceForOthers: true,
        askingPrice: 120,
      }),
    ).toEqual({
      name: "Road House",
      rv_length_ft: 30,
      rv_amperage: 50,
      max_occupants: 3,
      rv_dues_payer_user_id: "payer-1",
      mate_user_ids: ["m1", "m2"],
      hasSpaceForOthers: true,
      askingPrice: 120,
    });
  });

  it("nulls askingPrice when hasSpaceForOthers is false", () => {
    expect(
      buildRvShelterPayload({
        name: "Road House",
        rvLengthFt: 30,
        rvAmperage: 50,
        maxOccupants: 3,
        rvPayerIsSelf: true,
        rvDuesPayerId: "payer-1",
        mateIds: [],
        hasSpaceForOthers: false,
        askingPrice: 500,
      }).askingPrice,
    ).toBeNull();
  });

  it("filters mate search results by already selected ids", () => {
    const selectedMates: Array<{ id: string; name: string }> = [{ id: "a", name: "A" }];
    expect(
      computeAvailableMateSearchResults(
        [
          { id: "a", name: "A" },
          { id: "b", name: "B" },
        ],
        selectedMates,
      ),
    ).toEqual([{ id: "b", name: "B" }]);
  });

  it("derives root view from null path", () => {
    expect(deriveShelterWizardView({ path: null })).toBe("root");
  });

  it("derives tent view from tent path", () => {
    expect(deriveShelterWizardView({ path: "tent" })).toBe("tent");
  });

  it("derives rv-payer view from rv path", () => {
    expect(deriveShelterWizardView({ path: "rv" })).toBe("rv-payer");
  });

  it("derives join view from join path", () => {
    expect(deriveShelterWizardView({ path: "join" })).toBe("join");
  });

  it("formats occupant count labels", () => {
    expect(formatOccupantCount(1)).toBe("1 occupant");
    expect(formatOccupantCount(2)).toBe("2 occupants");
  });

  it("builds pending request summary with pluralization", () => {
    expect(buildPendingRequestSummary(["Alex"])).toBe("1 member wants to join your RV: Alex");
    expect(buildPendingRequestSummary(["Alex", "Taylor"])).toBe("2 members want to join your RV: Alex, Taylor");
  });

  it("derives rv payer description", () => {
    expect(deriveRvPayerDescription(true, "Pat")).toBe("You're paying the RV fees.");
    expect(deriveRvPayerDescription(false, "Pat")).toBe("Pat is paying the RV fees.");
    expect(deriveRvPayerDescription(false, null)).toBe("Someone else is paying the RV fees.");
  });
});
