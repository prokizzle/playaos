import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Button, Dialog, List, Portal, Text } from 'react-native-paper';
import { isUnscopedEventKey } from '@/lib/query-keys';
import { apiBaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { type EventCandidate, useEventScopeStore } from '@/stores/event-scope-store';

function describeDates(candidate: EventCandidate): string | undefined {
  if (candidate.startDate && candidate.endDate)
    return `${candidate.startDate} – ${candidate.endDate}`;
  return candidate.startDate ?? undefined;
}

/**
 * Asks which event to use when a member API answered 409 EVENT_REQUIRED (several published events
 * in the camp year). The choice is sent as `?eventId=` on the scoped routes from then on.
 */
export function EventPickerDialog() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  const ownerUserId = useEventScopeStore((s) => s.ownerUserId);
  const candidates = useEventScopeStore((s) => s.candidates);
  const visible = !!userId && candidates.length > 0;

  // Scoped query keys carry the pick (lib/query-keys.ts), so a pick change selects other cache
  // entries: reads re-key and fetch for the new event. One exception: when a pick is dropped (a
  // stale event), reads fall back to the null key, whose rows are what the server chose earlier and
  // may still be fresh. Those entries are reset, so they refetch rather than show old rows.
  // Sign-out clears the whole cache (use-sign-out).
  useEffect(
    () =>
      useEventScopeStore.subscribe((state, previous) => {
        const owner = state.ownerUserId;
        const dropped =
          owner !== null &&
          owner === previous.ownerUserId &&
          previous.selectedEventId !== null &&
          state.selectedEventId === null;
        if (!dropped) return;
        void queryClient.resetQueries({
          predicate: (query) => isUnscopedEventKey(query.queryKey, owner),
        });
      }),
    [queryClient],
  );

  // A pick belongs to the account that made it: load this account's stored pick, and never let
  // another account inherit one. A stored pick is checked against the next 409's candidates.
  useEffect(() => {
    if (ownerUserId === userId) return;
    const store = useEventScopeStore.getState();
    if (userId) store.hydrate(userId, apiBaseUrl);
    else store.reset();
  }, [ownerUserId, userId]);

  function choose(eventId: string) {
    if (!userId) return;
    useEventScopeStore.getState().selectEvent(userId, eventId);
  }

  function dismiss() {
    if (!userId) return;
    useEventScopeStore.getState().offerCandidates(userId, []);
  }

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={dismiss} testID="event-picker-dialog">
        <Dialog.Title>Which event?</Dialog.Title>
        <Dialog.Content>
          <Text variant="bodyMedium">Your camp has more than one event this year. Pick one.</Text>
          {candidates.map((candidate) => (
            <List.Item
              key={candidate.id}
              title={candidate.name}
              description={describeDates(candidate)}
              onPress={() => choose(candidate.id)}
              testID={`event-picker-option-${candidate.id}`}
              accessibilityRole="button"
            />
          ))}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={dismiss}>Not now</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
