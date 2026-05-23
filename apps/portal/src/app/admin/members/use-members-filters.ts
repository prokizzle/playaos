"use client";

import { create } from "zustand";

export type AttendingFilter = "true" | "all";

interface MembersFiltersState {
  role: string;
  status: string;
  attending: AttendingFilter;
  search: string;
  debouncedSearch: string;
  setRole: (role: string) => void;
  setStatus: (status: string) => void;
  setAttending: (attending: AttendingFilter) => void;
  setSearch: (search: string) => void;
  setDebouncedSearch: (search: string) => void;
  resetFilters: () => void;
}

const DEFAULTS = {
  role: "all",
  status: "all",
  attending: "true" as AttendingFilter,
  search: "",
  debouncedSearch: "",
};

export const useMembersFilters = create<MembersFiltersState>((set) => ({
  ...DEFAULTS,
  setRole: (role) => set({ role }),
  setStatus: (status) => set({ status }),
  setAttending: (attending) => set({ attending }),
  setSearch: (search) => set({ search }),
  setDebouncedSearch: (debouncedSearch) => set({ debouncedSearch }),
  resetFilters: () => set({ ...DEFAULTS }),
}));

/**
 * True when any filter deviates from its default value.
 * Uses `search` (not `debouncedSearch`) intentionally so the Clear button
 * appears immediately as the user types, rather than after the 300ms debounce.
 */
export function useHasActiveFilters() {
  const role = useMembersFilters((s) => s.role);
  const status = useMembersFilters((s) => s.status);
  const attending = useMembersFilters((s) => s.attending);
  const search = useMembersFilters((s) => s.search);
  return role !== DEFAULTS.role || status !== DEFAULTS.status || attending !== DEFAULTS.attending || search !== "";
}
