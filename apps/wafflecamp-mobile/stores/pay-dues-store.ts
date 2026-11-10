import { create } from 'zustand';
import { api } from '@/lib/api';
import { DUES_TIERS, type DuesTier } from '@/lib/content/camp-info';
import { runEventScoped, withEventId } from '@/lib/event-scope';
import { logger } from '@/lib/logger';
import { useToastStore } from '@/stores/toast-store';

function tierIndex(tier: DuesTier): number {
  return DUES_TIERS.findIndex((t) => t.id === tier);
}

interface PayDuesStore {
  selectedTier: DuesTier | null;
  minTier: DuesTier | null;
  userId: string | null;
  isPending: boolean;
  latestRequestId: number;
  setInitialTier: (tier: DuesTier | null) => void;
  setMinTier: (tier: DuesTier | null) => void;
  setUserId: (userId: string) => void;
  changeTier: (tier: DuesTier) => void;
}

export const usePayDuesStore = create<PayDuesStore>((set, get) => ({
  selectedTier: null,
  minTier: null,
  userId: null,
  isPending: false,
  latestRequestId: 0,

  setInitialTier: (tier) => set({ selectedTier: tier }),

  setMinTier: (tier) => set({ minTier: tier }),

  setUserId: (userId) => {
    if (get().userId === userId) return;
    set({
      userId,
      selectedTier: null,
      minTier: null,
      isPending: false,
      latestRequestId: get().latestRequestId + 1,
    });
  },

  changeTier: (tier) => {
    const { minTier } = get();
    if (minTier && tierIndex(tier) < tierIndex(minTier)) {
      logger.warn('Attempted to select tier below minimum', { tier, minTier });
      useToastStore
        .getState()
        .showToast('error', `Minimum tier is ${minTier} for your transport mode.`);
      return;
    }

    const userId = get().userId;
    if (!userId) {
      logger.warn('changeTier called without userId — tier will not persist');
      return;
    }

    const previousTier = get().selectedTier;
    const requestId = get().latestRequestId + 1;
    set({ selectedTier: tier, isPending: true, latestRequestId: requestId });

    runEventScoped(
      ({ eventId, options }) =>
        api.post(
          withEventId('/api/member/dues', eventId),
          { tier, expectedUserId: userId },
          options,
        ),
      { kind: 'write' },
    )
      .catch((error: unknown) => {
        if (get().userId !== userId) return;
        logger.captureException(error, { context: 'pay-dues-tier-save', userId, tier });
        // Roll back optimistic update if this is still the latest request
        if (get().userId === userId && get().latestRequestId === requestId) {
          set({ selectedTier: previousTier });
        }
        useToastStore
          .getState()
          .showToast('error', 'Failed to save tier selection. Please try again.');
      })
      .finally(() => {
        if (get().userId === userId && get().latestRequestId === requestId) {
          set({ isPending: false });
        }
      });
  },
}));

/** Convenience hook for components */
export function usePayDuesTier() {
  const selectedTier = usePayDuesStore((s) => s.selectedTier);
  const isPending = usePayDuesStore((s) => s.isPending);
  const changeTier = usePayDuesStore((s) => s.changeTier);

  return { selectedTier, onTierChange: changeTier, isPending };
}
