import { type ApiRequestOptions, api } from '@/lib/api';
import { logger } from '@/lib/logger';
import { syncStorage } from '@/lib/mmkv-storage';
import {
  captureOfflineMutationOwner,
  type OfflineMutationOwner,
  OfflineReplayContextError,
  readOfflineMutationOwner,
} from '@/lib/offline/mutation-context';
import { REPLAY_NOTICE, replayNotice } from '@/lib/offline/replay-notice';
import { updateMyProfile, upsertMyCampYear } from '@/lib/queries/profiles';
import { executePackingApiWrite, type PackingApiWrite } from '@/lib/services/packing-requests';
import { executeProfileApiWrite, type ProfileApiWrite } from '@/lib/services/profile-requests';
import { executeCancelShift, executeSignUpForShift } from '@/lib/services/shift-requests';
import { supabase } from '@/lib/supabase';
import type { MemberProfile } from '@/types/member';

const OFFLINE_MUTATION_QUEUE_KEY = 'wafflecamp-offline-mutation-queue';
const queueListeners = new Set<(count: number) => void>();
let queueEpoch = 0;
let flushInFlight: Promise<number> | null = null;
let flushEpoch = 0;

type OfflineMutationBase = {
  id: string;
  createdAt: string;
  owner?: OfflineMutationOwner;
  /** Why replay stopped at this entry, for Pending changes; cleared when it is retried. */
  notice?: string;
};

export type OfflineMutation =
  | (OfflineMutationBase & { kind: 'packing-api-v1'; payload: PackingApiWrite })
  | (OfflineMutationBase & {
      kind: 'profile-api-v1';
      payload: ProfileApiWrite;
    })
  | (OfflineMutationBase & {
      kind: 'packing-status';
      payload: { userId: string; itemId: string; status: string; year?: number };
    })
  | (OfflineMutationBase & {
      kind: 'profile-update';
      payload: { userId: string; data: Partial<MemberProfile>; year?: number };
    })
  | (OfflineMutationBase & {
      kind: 'shelter-invite-response' | 'shelter-invite-response-v1';
      payload: { assignmentId: string; accept: boolean };
    })
  | (OfflineMutationBase & {
      kind: 'bike-rental-request' | 'bike-rental-request-v1';
      payload: { bikeTypeId: string };
    })
  | (OfflineMutationBase & {
      kind: 'shift-signup' | 'shift-signup-v1';
      /** `eventId`: the event picked when the member acted (playa-0i3qp.11.43); absent before. */
      payload: { shiftId: string; eventId?: string };
    })
  | (OfflineMutationBase & {
      kind: 'shift-cancel' | 'shift-cancel-v1';
      payload: { signupId: string; eventId?: string };
    });

function parseQueue(raw: string | null): OfflineMutation[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as OfflineMutation[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readQueue(): OfflineMutation[] {
  return parseQueue(syncStorage.getItem(OFFLINE_MUTATION_QUEUE_KEY));
}

function writeQueue(queue: OfflineMutation[]): void {
  if (!queue.length) {
    syncStorage.removeItem(OFFLINE_MUTATION_QUEUE_KEY);
    for (const listener of queueListeners) {
      listener(0);
    }
    return;
  }
  syncStorage.setItem(OFFLINE_MUTATION_QUEUE_KEY, JSON.stringify(queue));
  for (const listener of queueListeners) {
    listener(queue.length);
  }
}

export function getQueuedOfflineMutations(): OfflineMutation[] {
  return readQueue();
}

function needsAccountOwner(kind: OfflineMutation['kind']): boolean {
  return (
    kind === 'bike-rental-request-v1' ||
    kind === 'shift-signup-v1' ||
    kind === 'shift-cancel-v1' ||
    kind === 'shelter-invite-response-v1'
  );
}

export function enqueueOfflineMutation(
  mutation: Omit<OfflineMutation, 'id' | 'createdAt'>,
  initiatingOwner?: OfflineMutationOwner,
): void {
  if (
    ['bike-rental-request', 'shift-signup', 'shift-cancel', 'shelter-invite-response'].includes(
      mutation.kind,
    )
  ) {
    throw new OfflineReplayContextError(
      'This older pending edit needs reconciliation before retrying.',
    );
  }
  const owner = needsAccountOwner(mutation.kind)
    ? readOfflineMutationOwner(initiatingOwner ?? captureOfflineMutationOwner())
    : undefined;
  if (owner && owner.authUserId !== captureOfflineMutationOwner().authUserId) {
    throw new OfflineReplayContextError('The account changed before this edit could be queued.');
  }
  const queue = readQueue();
  queue.push({
    ...mutation,
    ...(owner ? { owner } : {}),
    id: `${mutation.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  } as OfflineMutation);
  writeQueue(queue);
}

export function exportOfflineMutations(): string {
  return JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), mutations: readQueue() },
    null,
    2,
  );
}

export async function discardOfflineMutation(id: string): Promise<boolean> {
  // Let replay acknowledge dispatched work before removing another entry.
  while (flushInFlight) await flushInFlight;
  const queue = readQueue();
  const remaining = queue.filter((entry) => entry.id !== id);
  if (remaining.length === queue.length) return false;
  writeQueue(remaining);
  return true;
}

export function clearOfflineMutations(): void {
  queueEpoch += 1;
  writeQueue([]);
}

export function subscribeOfflineMutationQueue(listener: (count: number) => void): () => void {
  queueListeners.add(listener);
  return () => {
    queueListeners.delete(listener);
  };
}

/** A legacy entry's own year. Without one it is kept for the member, never guessed. */
function requireCapturedYear(year: number | undefined): number {
  if (year === undefined || !Number.isInteger(year)) {
    throw new OfflineReplayContextError(REPLAY_NOTICE.noYear);
  }
  return year;
}

/** Record (or clear) the notice on one entry of the latest queue. */
function setNotice(id: string, notice: string | undefined): void {
  const queue = readQueue();
  const entry = queue.find((candidate) => candidate.id === id);
  if (!entry || entry.notice === notice) return;
  writeQueue(
    queue.map((candidate) => {
      if (candidate.id !== id) return candidate;
      const { notice: _previous, ...rest } = candidate;
      return (notice === undefined ? rest : { ...rest, notice }) as OfflineMutation;
    }),
  );
}

async function runMutation(mutation: OfflineMutation, epoch: number): Promise<void> {
  if (
    ['bike-rental-request', 'shift-signup', 'shift-cancel', 'shelter-invite-response'].includes(
      mutation.kind,
    )
  ) {
    throw new OfflineReplayContextError(
      'This older pending edit needs reconciliation before retrying.',
    );
  }

  if (mutation.kind === 'packing-api-v1') {
    await executePackingApiWrite(mutation.payload, () => epoch === queueEpoch);
    return;
  }
  if (mutation.kind === 'profile-api-v1') {
    await executeProfileApiWrite(mutation.payload, () => epoch === queueEpoch);
    return;
  }
  let requestOptions: ApiRequestOptions | undefined;
  let owner: OfflineMutationOwner | undefined;
  if (needsAccountOwner(mutation.kind)) {
    owner = readOfflineMutationOwner(mutation.owner);
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();
    if (error) throw error;
    if (session?.user.id !== owner.authUserId) {
      throw new OfflineReplayContextError(
        'Sign in to the account that created this pending edit before retrying.',
      );
    }
    if (epoch !== queueEpoch) return;
    requestOptions = {
      expectedAuthUserId: owner.authUserId,
      isCurrent: () => epoch === queueEpoch,
    };
  }
  // Every older entry carries legacy identifiers (some carry no account at all).
  // Retain it instead of translating it or sending canonical credentials to legacy DB calls.
  const profile = requestOptions
    ? await api.get<MemberProfile>('/api/member/profile', requestOptions)
    : await api.get<MemberProfile>('/api/member/profile');
  if (owner && profile.id !== owner.authUserId) {
    throw new OfflineReplayContextError('The profile for this pending edit changed.');
  }
  if (profile.profileBackend !== 'legacy') {
    throw new Error('Legacy offline edits need reconciliation before replay on this backend.');
  }
  if (epoch !== queueEpoch) return;
  if (mutation.kind === 'packing-status') {
    const { userId, itemId, status, year } = mutation.payload;
    // Never a year from when the edit was saved or from the device clock (playa-0i3qp.11.4.7).
    const targetYear = requireCapturedYear(year);
    const { error } = await supabase.from('member_packing_items').upsert(
      {
        user_id: userId,
        item_id: itemId,
        year: targetYear,
        status,
      },
      { onConflict: 'user_id,item_id,year' },
    );
    if (error) {
      throw error;
    }
    return;
  }

  if (mutation.kind === 'profile-update') {
    const { userId, data, year } = mutation.payload;
    const targetYear = requireCapturedYear(year);
    const { data: updated, error } = await updateMyProfile(supabase, userId, data);
    if (error) {
      throw error;
    }
    if (!updated) {
      throw new Error('Profile not found');
    }
    if (epoch !== queueEpoch) return;
    const { error: campYearError } = await upsertMyCampYear(supabase, userId, targetYear, data);
    if (campYearError) {
      throw campYearError;
    }
    return;
  }

  if (mutation.kind === 'shelter-invite-response-v1') {
    await api.post<{ success: boolean }>(
      '/api/member/shelter/respond',
      mutation.payload,
      requestOptions,
    );
    return;
  }

  if (mutation.kind === 'bike-rental-request-v1') {
    await api.post('/api/member/bikes', mutation.payload, requestOptions);
    return;
  }

  if (mutation.kind === 'shift-signup-v1') {
    // The event captured at enqueue, never today's pick. Older entries carry none.
    await executeSignUpForShift(
      mutation.payload.shiftId,
      requestOptions,
      mutation.payload.eventId ?? null,
    );
    return;
  }

  if (mutation.kind === 'shift-cancel-v1') {
    await executeCancelShift(
      mutation.payload.signupId,
      requestOptions,
      mutation.payload.eventId ?? null,
    );
    return;
  }

  throw new Error('Unsupported offline mutation kind');
}

async function flushQueue(epoch: number): Promise<number> {
  const queue = readQueue();
  let processed = 0;

  for (const mutation of queue) {
    if (epoch !== queueEpoch) break;
    try {
      await runMutation(mutation, epoch);
      if (epoch !== queueEpoch) break;
      processed += 1;
      // Persist each acknowledgement against the latest queue, including edits added while awaiting.
      writeQueue(readQueue().filter((entry) => entry.id !== mutation.id));
    } catch (error) {
      if (epoch !== queueEpoch) break;
      const context = { context: 'offline-mutation-flush', mutationKind: mutation.kind };
      const notice = replayNotice(error);
      const isContextRefusal =
        error instanceof Error &&
        (error.name === 'OfflineReplayContextError' || error.name === 'ApiRequestContextError');
      // Kept with a notice that says what to do. A refusal for another account, host or backend says
      // nothing about the event, so it keeps an older notice; any other failure clears it.
      if (notice !== null) setNotice(mutation.id, notice);
      else if (!isContextRefusal) setNotice(mutation.id, undefined);
      if (isContextRefusal) {
        logger.warn('Pending offline edit retained after account or backend change', context);
      } else {
        logger.captureException(error, context);
      }
      // Preserve ordering: replaying newer edits before a failed older edit can overwrite them on retry.
      break;
    }
  }

  return processed;
}

export function flushOfflineMutations(): Promise<number> {
  if (flushInFlight) {
    if (flushEpoch === queueEpoch) return flushInFlight;
    // A replacement queue must wait for the old request, then replay its own entries/results.
    return flushInFlight.then(() => flushOfflineMutations());
  }
  flushEpoch = queueEpoch;
  flushInFlight = flushQueue(queueEpoch).finally(() => {
    flushInFlight = null;
  });
  return flushInFlight;
}
