import { describe, expect, it, vi } from 'vitest';
import { OfflineReplayContextError } from '@/lib/offline/mutation-context';
import { pendingEntryDetail } from '@/lib/offline/pending-entry';
import { REPLAY_NOTICE, replayNotice } from '@/lib/offline/replay-notice';

vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: { getState: () => ({ session: null }) } }));

describe('replay notices (playa-0i3qp.11.4.7)', () => {
  it.each([
    [{ status: 409, code: 'EVENT_REQUIRED', details: { candidates: [] } }, REPLAY_NOTICE.eventRequired],
    [{ status: 403, code: 'EVENT_READ_ONLY' }, REPLAY_NOTICE.eventReadOnly],
    [{ status: 404, code: 'NOT_FOUND', message: 'Event not found' }, REPLAY_NOTICE.eventNotFound],
    [{ status: 404, code: 'NOT_FOUND', message: 'Event not found: event-1' }, REPLAY_NOTICE.eventNotFound],
  ])('names what to do for %j', (error, notice) => {
    expect(replayNotice(error)).toBe(notice);
  });
  it('shows only its own copy for a context error, and nothing for transient failures', () => {
    expect(replayNotice(new OfflineReplayContextError(REPLAY_NOTICE.noYear))).toBe(REPLAY_NOTICE.noYear);
    // An entry kept for another account or backend stays byte-identical in storage.
    expect(replayNotice(new OfflineReplayContextError('The profile for this pending edit changed.'))).toBeNull();
    expect(replayNotice(new Error('Network request failed'))).toBeNull();
    expect(replayNotice({ status: 404, code: 'NOT_FOUND', message: 'Packing item not found' })).toBeNull();
  });
  it('describes the affected item, and never crashes on a damaged entry', () => {
    const base = { id: 'x', createdAt: '2026-08-01' };
    expect(
      pendingEntryDetail({ ...base, kind: 'packing-api-v1', payload: { itemId: 'i', status: 'have' } } as never),
    ).toBe('Item i: have');
    expect(pendingEntryDetail({ ...base, kind: 'profile-update' } as never)).toBeNull();
    expect(pendingEntryDetail({ ...base, kind: 'shift-signup-v1', payload: { shiftId: 's' } })).toBeNull();
  });
});
