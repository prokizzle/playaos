import { afterEach, describe, expect, it } from "vitest";

import { useShelterWizardStore } from "./use-shelter-wizard-store";

const MEMBER = { id: "member-1", name: "Jane Doe" };

describe("useShelterWizardStore", () => {
  afterEach(() => {
    useShelterWizardStore.getState().reset();
  });

  it("has correct defaults", () => {
    const state = useShelterWizardStore.getState();
    expect(state.wizardStep).toBe("select");
    expect(state.rvStep).toBe("dues_payer");
    expect(state.duesPayerChoice).toBe("me");
    expect(state.selectedDuesPayer).toBeNull();
    expect(state.rvDetails).toEqual({
      shelterType: "rv",
      name: "",
      rvLengthFt: "",
      rvAmperage: 30,
      maxOccupants: 1,
      mates: [],
    });
    expect(state.tentDetails).toEqual({
      shelterType: "tent",
      name: "",
      maxOccupants: 1,
      shelterDescription: "",
    });
    expect(state.joinStep).toBe("search");
    expect(state.selectedOwner).toBeNull();
    expect(state.shelters).toEqual([]);
    expect(state.selectedShelter).toBeNull();
    expect(state.sentSummary).toBeNull();
  });

  it("preserves rv sub-form progress across wizardStep navigation", () => {
    useShelterWizardStore.getState().setWizardStep("rv");
    useShelterWizardStore.getState().setRvStep("details");
    useShelterWizardStore.getState().setRvDetails({ name: "Winnie" });

    // Navigating back to the select step (unmounting RvShelterForm) must not
    // reset the in-progress sub-form — that's the bug this store fixes.
    useShelterWizardStore.getState().setWizardStep("select");
    useShelterWizardStore.getState().setWizardStep("rv");

    expect(useShelterWizardStore.getState().rvStep).toBe("details");
    expect(useShelterWizardStore.getState().rvDetails.name).toBe("Winnie");
  });

  it("adds and removes rv mates without duplicates", () => {
    useShelterWizardStore.getState().addRvMate(MEMBER);
    useShelterWizardStore.getState().addRvMate(MEMBER);
    expect(useShelterWizardStore.getState().rvDetails.mates).toHaveLength(1);

    useShelterWizardStore.getState().removeRvMate(MEMBER.id);
    expect(useShelterWizardStore.getState().rvDetails.mates).toHaveLength(0);
  });

  it("patches tentDetails without clobbering other fields", () => {
    useShelterWizardStore.getState().setTentDetails({ name: "Cozy Corner" });
    useShelterWizardStore.getState().setTentDetails({ maxOccupants: 3 });

    const { tentDetails } = useShelterWizardStore.getState();
    expect(tentDetails.name).toBe("Cozy Corner");
    expect(tentDetails.maxOccupants).toBe(3);
  });

  it("completeJoinRequest sets sentSummary and clears selection without touching wizardStep", () => {
    useShelterWizardStore.getState().setWizardStep("join");
    useShelterWizardStore.getState().setSelectedOwner(MEMBER);
    useShelterWizardStore.getState().setSelectedShelter({ id: "shelter-1", name: "Camp", shelterType: "tent" });

    // Regression (PLA-314 Sentry finding): if this touched wizardStep in the
    // same update, ShelterWizard would unmount JoinShelterForm before the
    // confirmation screen ever rendered.
    useShelterWizardStore.getState().completeJoinRequest({ ownerName: "Jane Doe", shelterName: "Camp" });

    const state = useShelterWizardStore.getState();
    expect(state.wizardStep).toBe("join");
    expect(state.sentSummary).toEqual({ ownerName: "Jane Doe", shelterName: "Camp" });
    expect(state.selectedOwner).toBeNull();
    expect(state.selectedShelter).toBeNull();
  });

  it("reset restores every field to its default", () => {
    useShelterWizardStore.getState().setWizardStep("join");
    useShelterWizardStore.getState().setJoinStep("confirm");
    useShelterWizardStore.getState().setSelectedOwner(MEMBER);
    useShelterWizardStore.getState().setSelectedShelter({ id: "shelter-1", name: "Camp", shelterType: "tent" });
    useShelterWizardStore.getState().setRvDetails({ name: "Winnie" });
    useShelterWizardStore.getState().completeJoinRequest({ ownerName: "Jane Doe", shelterName: "Camp" });

    useShelterWizardStore.getState().reset();

    const state = useShelterWizardStore.getState();
    expect(state.wizardStep).toBe("select");
    expect(state.joinStep).toBe("search");
    expect(state.selectedOwner).toBeNull();
    expect(state.selectedShelter).toBeNull();
    expect(state.rvDetails.name).toBe("");
    expect(state.sentSummary).toBeNull();
  });
});
