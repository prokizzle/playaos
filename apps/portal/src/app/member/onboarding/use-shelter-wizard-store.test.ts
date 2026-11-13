import { beforeEach, describe, expect, it } from "vitest";

import { createShelterWizardStore } from "./use-shelter-wizard-store";

const MEMBER = { id: "member-1", name: "Jane Doe" };

let store = createShelterWizardStore();

describe("useShelterWizardStore", () => {
  beforeEach(() => {
    store = createShelterWizardStore();
  });

  it("gives each store its own state (playa-0i3qp.11.136)", () => {
    store.getState().setTentDetails({ name: "Event A tent" });
    expect(createShelterWizardStore().getState().tentDetails.name).toBe("");
  });

  it("has correct defaults", () => {
    const state = store.getState();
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
    store.getState().setWizardStep("rv");
    store.getState().setRvStep("details");
    store.getState().setRvDetails({ name: "Winnie" });

    // Navigating back to the select step (unmounting RvShelterForm) must not
    // reset the in-progress sub-form — that's the bug this store fixes.
    store.getState().setWizardStep("select");
    store.getState().setWizardStep("rv");

    expect(store.getState().rvStep).toBe("details");
    expect(store.getState().rvDetails.name).toBe("Winnie");
  });

  it("adds and removes rv mates without duplicates", () => {
    store.getState().addRvMate(MEMBER);
    store.getState().addRvMate(MEMBER);
    expect(store.getState().rvDetails.mates).toHaveLength(1);

    store.getState().removeRvMate(MEMBER.id);
    expect(store.getState().rvDetails.mates).toHaveLength(0);
  });

  it("patches tentDetails without clobbering other fields", () => {
    store.getState().setTentDetails({ name: "Cozy Corner" });
    store.getState().setTentDetails({ maxOccupants: 3 });

    const { tentDetails } = store.getState();
    expect(tentDetails.name).toBe("Cozy Corner");
    expect(tentDetails.maxOccupants).toBe(3);
  });

  it("completeJoinRequest sets sentSummary and clears selection without touching wizardStep", () => {
    store.getState().setWizardStep("join");
    store.getState().setSelectedOwner(MEMBER);
    store.getState().setSelectedShelter({ id: "shelter-1", name: "Camp", shelterType: "tent" });

    // Regression (PLA-314 Sentry finding): if this touched wizardStep in the
    // same update, ShelterWizard would unmount JoinShelterForm before the
    // confirmation screen ever rendered.
    store.getState().completeJoinRequest({ ownerName: "Jane Doe", shelterName: "Camp" });

    const state = store.getState();
    expect(state.wizardStep).toBe("join");
    expect(state.sentSummary).toEqual({ ownerName: "Jane Doe", shelterName: "Camp" });
    expect(state.selectedOwner).toBeNull();
    expect(state.selectedShelter).toBeNull();
  });

  it("reset restores every field to its default", () => {
    store.getState().setWizardStep("join");
    store.getState().setJoinStep("confirm");
    store.getState().setSelectedOwner(MEMBER);
    store.getState().setSelectedShelter({ id: "shelter-1", name: "Camp", shelterType: "tent" });
    store.getState().setRvDetails({ name: "Winnie" });
    store.getState().completeJoinRequest({ ownerName: "Jane Doe", shelterName: "Camp" });

    store.getState().reset();

    const state = store.getState();
    expect(state.wizardStep).toBe("select");
    expect(state.joinStep).toBe("search");
    expect(state.selectedOwner).toBeNull();
    expect(state.selectedShelter).toBeNull();
    expect(state.rvDetails.name).toBe("");
    expect(state.sentSummary).toBeNull();
  });
});
