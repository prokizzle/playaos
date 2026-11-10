import { create } from 'zustand';
import { logger } from '@/lib/logger';
import { syncStorage } from '@/lib/mmkv-storage';

/** An event the member API offered in a 409 EVENT_REQUIRED (ADR-132). */
export interface EventCandidate {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
}

/**
 * Where an account's pick is kept between launches. The API host is the camp's portal, so user id
 * plus host names one account in one org. An event id is not a secret, so non-secure storage is fine.
 */
export function eventScopeStorageKey(userId: string, host: string): string {
  return `event-scope-v1:${host}:${userId}`;
}

function readStored(key: string): string | null {
  try {
    return syncStorage.getItem(key) || null;
  } catch (error) {
    logger.warn('Event scope read failed', {
      context: 'event-scope-storage',
      error: String(error),
    });
    return null;
  }
}

function writeStored(key: string, eventId: string | null): void {
  try {
    if (eventId) syncStorage.setItem(key, eventId);
    else syncStorage.removeItem(key);
  } catch (error) {
    logger.warn('Event scope write failed', {
      context: 'event-scope-storage',
      error: String(error),
    });
  }
}

interface EventScopeState {
  /** The auth user the pick belongs to; a different account never inherits it. */
  ownerUserId: string | null;
  /** Storage key for that account, once `hydrate` ran. Null: the pick is not persisted. */
  storageKey: string | null;
  /** The event sent as `?eventId=` on scoped member API calls. Null: let the server pick. */
  selectedEventId: string | null;
  /** Events to choose between, set when the server could not pick one. Empty: no picker. */
  candidates: EventCandidate[];
  /** The account whose request was offered `candidates`; another account never sees them. */
  candidatesOwnerUserId: string | null;
  /** Load the account's stored pick, checked against candidates that account was offered. */
  hydrate: (ownerUserId: string, host: string) => void;
  /**
   * A 409 for `accountUserId`'s request offered these events. A pick among them is kept and closes
   * the picker (returns true); a pick not among them is stale and dropped, and the picker opens.
   * Ignored (returns false) when the store belongs to a different account.
   */
  offerCandidates: (accountUserId: string, candidates: EventCandidate[]) => boolean;
  selectEvent: (ownerUserId: string, eventId: string) => void;
  /**
   * Drop the pick, here and in storage (a stale id, or sign-out). With `accountUserId`, only when
   * the store belongs to that account.
   */
  forgetSelection: (accountUserId?: string) => void;
  /** Clear in-memory state only; another account's stored pick is left alone. */
  reset: () => void;
}

export const useEventScopeStore = create<EventScopeState>((set, get) => ({
  ownerUserId: null,
  storageKey: null,
  selectedEventId: null,
  candidates: [],
  candidatesOwnerUserId: null,
  hydrate: (ownerUserId, host) => {
    const storageKey = eventScopeStorageKey(ownerUserId, host);
    const stored = readStored(storageKey);
    // Candidates offered to another account (e.g. left over after a session expired) are dropped.
    const candidates = get().candidatesOwnerUserId === ownerUserId ? get().candidates : [];
    if (stored && candidates.length > 0 && !candidates.some((c) => c.id === stored)) {
      writeStored(storageKey, null);
      set({
        ownerUserId,
        storageKey,
        selectedEventId: null,
        candidates,
        candidatesOwnerUserId: ownerUserId,
      });
      return;
    }
    set({
      ownerUserId,
      storageKey,
      selectedEventId: stored,
      candidates: stored ? [] : candidates,
      candidatesOwnerUserId: ownerUserId,
    });
  },
  offerCandidates: (accountUserId, candidates) => {
    const { ownerUserId, selectedEventId, storageKey } = get();
    if (ownerUserId && ownerUserId !== accountUserId) return false;
    if (selectedEventId && candidates.some((c) => c.id === selectedEventId)) {
      set({ candidates: [], candidatesOwnerUserId: accountUserId });
      return true;
    }
    if (selectedEventId && storageKey) writeStored(storageKey, null);
    set({ selectedEventId: null, candidates, candidatesOwnerUserId: accountUserId });
    return false;
  },
  selectEvent: (ownerUserId, eventId) => {
    const { storageKey } = get();
    const key = get().ownerUserId === ownerUserId ? storageKey : null;
    if (key) writeStored(key, eventId);
    set({
      ownerUserId,
      storageKey: key,
      selectedEventId: eventId,
      candidates: [],
      candidatesOwnerUserId: null,
    });
  },
  forgetSelection: (accountUserId) => {
    const { ownerUserId, storageKey } = get();
    if (accountUserId !== undefined && ownerUserId && ownerUserId !== accountUserId) return;
    if (storageKey) writeStored(storageKey, null);
    set({ selectedEventId: null });
  },
  reset: () =>
    set({
      ownerUserId: null,
      storageKey: null,
      selectedEventId: null,
      candidates: [],
      candidatesOwnerUserId: null,
    }),
}));
