import { useQueryClient } from '@tanstack/react-query';
import { type JSX, useEffect, useState } from 'react';
import { Alert, ScrollView, Share } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import {
  discardOfflineMutation,
  exportOfflineMutations,
  flushOfflineMutations,
  getQueuedOfflineMutations,
  subscribeOfflineMutationQueue,
} from '@/lib/offline/mutation-queue';
import { HELD_BEHIND_NOTICE, pendingEntryDetail } from '@/lib/offline/pending-entry';

const labels: Record<string, string> = {
  'profile-api-v1': 'Profile change',
  'profile-update': 'Profile change',
  'packing-status': 'Packing change',
  'packing-api-v1': 'Packing change',
  'shelter-invite-response': 'Shelter response',
  'shelter-invite-response-v1': 'Shelter response',
  'bike-rental-request': 'Bike request',
  'bike-rental-request-v1': 'Bike request',
  'shift-signup': 'Shift signup',
  'shift-signup-v1': 'Shift signup',
  'shift-cancel': 'Shift cancellation',
  'shift-cancel-v1': 'Shift cancellation',
};

export function PendingChangesDialog({
  isOnline,
  onClose,
}: {
  isOnline: boolean;
  onClose: () => void;
}): JSX.Element {
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState(getQueuedOfflineMutations);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => subscribeOfflineMutationQueue(() => setQueue(getQueuedOfflineMutations())), []);
  const firstHeldId = queue.find((entry) => entry.notice !== undefined)?.id;

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch {
      setMessage('Could not complete that action. Review the pending list and try again.');
    } finally {
      setBusy(false);
    }
  }

  function discard(id: string): void {
    Alert.alert(
      'Remove pending change?',
      'Only remove it after saving it again or deciding you no longer need it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              await discardOfflineMutation(id);
            }),
        },
      ],
    );
  }

  return (
    <Portal>
      <Dialog visible onDismiss={busy ? undefined : onClose}>
        <Dialog.Title>Pending changes</Dialog.Title>
        <Dialog.Content>
          <Text>
            Some edits cannot sync automatically. Export a copy, then re-enter them on the current
            screens before removing them here.
          </Text>
          <Text>
            Exports include personal details. Choose where to save them. Export before signing out;
            signing out clears pending edits.
          </Text>
          <ScrollView style={{ maxHeight: 240 }}>
            {queue.length === 0 ? (
              <Text>No pending changes.</Text>
            ) : (
              queue.map((entry) => {
                const detail = pendingEntryDetail(entry);
                const isFirstHeld = entry.notice !== undefined && entry.id === firstHeldId;
                return (
                  <Dialog.Content key={entry.id}>
                    <Text>{labels[entry.kind] ?? 'Saved change'}</Text>
                    {detail ? <Text>{detail}</Text> : null}
                    <Text>{entry.createdAt}</Text>
                    {entry.notice ? <Text accessibilityRole="alert">{entry.notice}</Text> : null}
                    {isFirstHeld && queue.length > 1 ? <Text>{HELD_BEHIND_NOTICE}</Text> : null}
                    <Button disabled={busy} onPress={() => discard(entry.id)}>
                      Remove
                    </Button>
                  </Dialog.Content>
                );
              })
            )}
          </ScrollView>
          {message ? <Text accessibilityRole="alert">{message}</Text> : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button
            disabled={busy || queue.length === 0}
            onPress={() =>
              void run(async () => {
                await Share.share({
                  title: 'Pending camp changes',
                  message: exportOfflineMutations(),
                });
              })
            }
          >
            Export
          </Button>
          <Button
            disabled={busy || !isOnline || queue.length === 0}
            onPress={() =>
              void run(async () => {
                const processed = await flushOfflineMutations();
                if (processed > 0) await queryClient.invalidateQueries();
                setMessage(
                  getQueuedOfflineMutations().length > 0
                    ? 'Some changes are still pending. Keep a copy before re-entering them.'
                    : 'No pending changes.',
                );
              })
            }
          >
            Retry
          </Button>
          <Button disabled={busy} onPress={onClose}>
            Close
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
