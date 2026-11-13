"use client";

import { createContext, createElement, type ReactNode, useContext, useState } from "react";

import { createStore, type StoreApi, useStore } from "zustand";

import type { TentShelterType } from "./actions";
import type { MemberSearchResult } from "./member-search-input";

export type WizardStep = "select" | "tent" | "rv" | "join";
export type RvStep = "dues_payer" | "details";
export type JoinStep = "search" | "confirm";
export type DuesPayerChoice = "me" | "someone_else";

export interface ShelterSearchResult {
  id: string;
  name: string | null;
  shelterType: string;
}

interface RvDetails {
  shelterType: "rv" | "trailer";
  name: string;
  rvLengthFt: number | "";
  rvAmperage: 30 | 50;
  maxOccupants: number;
  mates: MemberSearchResult[];
}

interface TentDetails {
  shelterType: TentShelterType;
  name: string;
  maxOccupants: number;
  shelterDescription: string;
}

const RV_DETAILS_DEFAULTS: RvDetails = {
  shelterType: "rv",
  name: "",
  rvLengthFt: "",
  rvAmperage: 30,
  maxOccupants: 1,
  mates: [],
};

const TENT_DETAILS_DEFAULTS: TentDetails = {
  shelterType: "tent",
  name: "",
  maxOccupants: 1,
  shelterDescription: "",
};

export interface JoinSentSummary {
  ownerName: string;
  shelterName: string;
}

const DEFAULTS = {
  wizardStep: "select" as WizardStep,
  rvStep: "dues_payer" as RvStep,
  duesPayerChoice: "me" as DuesPayerChoice,
  selectedDuesPayer: null as MemberSearchResult | null,
  rvDetails: RV_DETAILS_DEFAULTS,
  tentDetails: TENT_DETAILS_DEFAULTS,
  joinStep: "search" as JoinStep,
  selectedOwner: null as MemberSearchResult | null,
  shelters: [] as ShelterSearchResult[],
  selectedShelter: null as ShelterSearchResult | null,
  sentSummary: null as JoinSentSummary | null,
};

export interface ShelterWizardState {
  wizardStep: WizardStep;
  setWizardStep: (step: WizardStep) => void;

  rvStep: RvStep;
  setRvStep: (step: RvStep) => void;
  duesPayerChoice: DuesPayerChoice;
  setDuesPayerChoice: (choice: DuesPayerChoice) => void;
  selectedDuesPayer: MemberSearchResult | null;
  setSelectedDuesPayer: (member: MemberSearchResult | null) => void;
  rvDetails: RvDetails;
  setRvDetails: (patch: Partial<RvDetails>) => void;
  addRvMate: (member: MemberSearchResult) => void;
  removeRvMate: (id: string) => void;

  tentDetails: TentDetails;
  setTentDetails: (patch: Partial<TentDetails>) => void;

  joinStep: JoinStep;
  setJoinStep: (step: JoinStep) => void;
  selectedOwner: MemberSearchResult | null;
  setSelectedOwner: (member: MemberSearchResult | null) => void;
  shelters: ShelterSearchResult[];
  setShelters: (shelters: ShelterSearchResult[]) => void;
  selectedShelter: ShelterSearchResult | null;
  setSelectedShelter: (shelter: ShelterSearchResult | null) => void;
  sentSummary: JoinSentSummary | null;
  /**
   * Records the join request's confirmation copy and clears the search/select
   * fields, but deliberately leaves wizardStep untouched — reset() flipping it
   * back to "select" in the same batch as this update would unmount
   * JoinShelterForm before it ever renders the confirmation screen.
   */
  completeJoinRequest: (summary: JoinSentSummary) => void;

  reset: () => void;
}

/**
 * One store per mounted wizard (playa-0i3qp.11.136). The member layout keys its gate area on the
 * rendered event, so a scope change mounts a new wizard with a fresh store: values typed for one
 * event never render, or reach an action, under another. A module-level store was shared by every
 * wizard in the tab and outlived that remount.
 */
export function createShelterWizardStore(): StoreApi<ShelterWizardState> {
  return createStore<ShelterWizardState>((set) => ({
    ...DEFAULTS,

    setWizardStep: (wizardStep) => set({ wizardStep }),

    setRvStep: (rvStep) => set({ rvStep }),
    setDuesPayerChoice: (duesPayerChoice) => set({ duesPayerChoice }),
    setSelectedDuesPayer: (selectedDuesPayer) => set({ selectedDuesPayer }),
    setRvDetails: (patch) => set((s) => ({ rvDetails: { ...s.rvDetails, ...patch } })),
    addRvMate: (member) =>
      set((s) => ({
        rvDetails: {
          ...s.rvDetails,
          mates: s.rvDetails.mates.some((m) => m.id === member.id) ? s.rvDetails.mates : [...s.rvDetails.mates, member],
        },
      })),
    removeRvMate: (id) =>
      set((s) => ({ rvDetails: { ...s.rvDetails, mates: s.rvDetails.mates.filter((m) => m.id !== id) } })),

    setTentDetails: (patch) => set((s) => ({ tentDetails: { ...s.tentDetails, ...patch } })),

    setJoinStep: (joinStep) => set({ joinStep }),
    setSelectedOwner: (selectedOwner) => set({ selectedOwner }),
    setShelters: (shelters) => set({ shelters }),
    setSelectedShelter: (selectedShelter) => set({ selectedShelter }),
    completeJoinRequest: (sentSummary) =>
      set({ sentSummary, selectedOwner: null, shelters: [], selectedShelter: null, joinStep: "search" }),

    reset: () => set({ ...DEFAULTS }),
  }));
}

const ShelterWizardStoreContext = createContext<StoreApi<ShelterWizardState> | null>(null);

/** Gives the wizard under it its own store, created once per mount. */
export function ShelterWizardStoreProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createShelterWizardStore);
  return createElement(ShelterWizardStoreContext.Provider, { value: store }, children);
}

export function useShelterWizardStore<T>(selector: (state: ShelterWizardState) => T): T {
  const store = useContext(ShelterWizardStoreContext);
  if (!store) throw new Error("useShelterWizardStore must be used inside ShelterWizardStoreProvider");
  return useStore(store, selector);
}
