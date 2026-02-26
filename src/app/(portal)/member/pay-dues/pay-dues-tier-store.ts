"use client";

import { create } from "zustand";

import type { DuesTier } from "@/lib/content";

import { saveDuesTier } from "./actions";

interface PayDuesTierStore {
  selectedTier: DuesTier | null;
  userId: string | null;
  isPending: boolean;
  latestRequestId: number;
  setInitialTier: (tier: DuesTier | null) => void;
  setUserId: (userId: string) => void;
  changeTier: (tier: DuesTier) => void;
}

/**
 * Zustand store for managing selected tier state across the Pay Dues page.
 */
export const usePayDuesTierStore = create<PayDuesTierStore>((set, get) => ({
  selectedTier: null,
  userId: null,
  isPending: false,
  latestRequestId: 0,
  setInitialTier: (tier) => {
    set({ selectedTier: tier });
  },
  setUserId: (userId) => {
    set({ userId });
  },
  changeTier: (tier) => {
    const userId = get().userId;

    if (!userId) {
      return;
    }

    const requestId = get().latestRequestId + 1;
    set({ selectedTier: tier, isPending: true, latestRequestId: requestId });

    // Only clear pending for the latest in-flight request.
    saveDuesTier(userId, tier).finally(() => {
      if (get().latestRequestId === requestId) {
        set({ isPending: false });
      }
    });
  },
}));

/**
 * Hook to access and update tier state.
 * Wraps Zustand store with React hooks for transitions.
 */
export function usePayDuesTier() {
  const selectedTier = usePayDuesTierStore((state) => state.selectedTier);
  const isPending = usePayDuesTierStore((state) => state.isPending);
  const changeTier = usePayDuesTierStore((state) => state.changeTier);

  return {
    selectedTier,
    onTierChange: changeTier,
    isPending,
  };
}
