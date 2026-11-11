import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { createProfileApiWrite, executeProfileApiWrite } from '@/lib/services/profile-requests';
import { supabase } from '@/lib/supabase';
import type { MemberProfile } from '@/types/member';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test', supabase: { auth: { getSession: vi.fn() } } }));
const profile: MemberProfile = {
  id: 'profile-1', profileYear: 2030, profileBackend: 'playaos', profileWriteVersion: 1, profileApiBaseUrl: 'https://api.test',
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'auth-1' } } }, error: null } as never);
  vi.mocked(api.get).mockResolvedValue(profile);
  vi.mocked(api.patch).mockResolvedValue({ success: true });
});
describe('bound profile request', () => {
  it('uses distinct auth/profile identities, captured year and nullable clears', async () => {
    const write = createProfileApiWrite('auth-1', profile, { phone: '', yearsAttended: [] });
    vi.mocked(api.get).mockResolvedValue({ ...profile, profileYear: 2031 });
    await executeProfileApiWrite(write);
    expect(api.patch).toHaveBeenCalledWith('/api/member/profile', {
      phone: null, yearsAttended: [], year: 2030, expectedProfileId: 'profile-1', expectedBackend: 'playaos',
    }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
  });
  it.each([
    { profileApiBaseUrl: undefined }, { profileApiBaseUrl: 'https://other.test' },
    { profileYear: undefined }, { profileYear: 2024.5 }, { profileBackend: undefined },
    { profileWriteVersion: undefined }, { profileWriteVersion: 2 }, { id: '' },
  ])('refuses missing or unsupported target metadata: %j', (change) => {
    expect(() => createProfileApiWrite('auth-1', { ...profile, ...change }, {})).toThrow('Refresh');
  });
  it.each([{ id: 'other' }, { profileBackend: 'legacy' }, { profileWriteVersion: 0 }])(
    'refuses a changed server target: %j', async (change) => {
      const write = createProfileApiWrite('auth-1', profile, { bio: 'hello' });
      vi.mocked(api.get).mockResolvedValue({ ...profile, ...change });
      await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
      expect(api.patch).not.toHaveBeenCalled();
    },
  );
  it('refuses a changed account before requesting its profile', async () => {
    const write = createProfileApiWrite('auth-1', profile, {});
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'other' } } }, error: null } as never);
    await expect(executeProfileApiWrite(write)).rejects.toThrow('account');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });
  it.each([
    { data: { session: null }, error: null },
    { data: { session: null }, error: { message: 'session unavailable' } },
  ])('refuses a missing or unreadable session before preflight: %j', async (session) => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue(session as never);
    await expect(executeProfileApiWrite(createProfileApiWrite('auth-1', profile, {}))).rejects.toThrow('account');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('does not start preflight for a cancelled generation', async () => {
    await expect(executeProfileApiWrite(createProfileApiWrite('auth-1', profile, {}), () => false)).rejects.toThrow('cancelled');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });
  it.each([{ authUserId: '' }, { profileId: '' }, { year: 2024.5 }, { backend: 'unknown' }])(
    'does not dispatch malformed persisted targets: %j', async (change) => {
      const write = { ...createProfileApiWrite('auth-1', profile, {}), ...change };
      await expect(executeProfileApiWrite(write as ReturnType<typeof createProfileApiWrite>)).rejects.toThrow('target changed');
      expect(api.patch).not.toHaveBeenCalled();
    },
  );
  it('refuses a changed API host' , async () => {
    const write = createProfileApiWrite('auth-1', profile, {});
    await expect(executeProfileApiWrite({ ...write, apiBaseUrl: 'https://other.test' })).rejects.toThrow('target changed');
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('propagates server rejection instead of reporting a successful save', async () => {
    vi.mocked(api.patch).mockRejectedValue(new Error('Backend changed'));
    await expect(executeProfileApiWrite(createProfileApiWrite('auth-1', profile, {}))).rejects.toThrow('Backend changed');
  });
});

describe('event-scoped profile request (playa-0i3qp.11.4.7)', () => {
  const EVENT = 'event-1';
  const eventProfile: MemberProfile = { ...profile, profileYear: null, profileEventId: EVENT };
  const expected = { expectedProfileId: 'profile-1', expectedBackend: 'playaos' };
  beforeEach(() => vi.mocked(api.get).mockResolvedValue(eventProfile));

  it('sends annual attendance history apart from the event save, which refuses it', async () => {
    const write = createProfileApiWrite('auth-1', eventProfile, { bio: 'hi', yearsAttended: [2024] });
    await executeProfileApiWrite(write);
    expect(api.patch).toHaveBeenNthCalledWith(1, '/api/member/profile', { bio: 'hi', eventId: EVENT, ...expected }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
    expect(api.patch).toHaveBeenNthCalledWith(2, '/api/member/profile', { yearsAttended: [2024], ...expected }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
  });
  it('sends only the annual request when the edit is attendance history alone', async () => {
    await executeProfileApiWrite(createProfileApiWrite('auth-1', eventProfile, { yearsAttended: [] }));
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/api/member/profile', { yearsAttended: [], ...expected }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
  });
  it('sends one event request when there is no attendance history', async () => {
    await executeProfileApiWrite(createProfileApiWrite('auth-1', eventProfile, { bio: 'hi' }));
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/api/member/profile', { bio: 'hi', eventId: EVENT, ...expected }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
  });
  it.each([
    ['an older host answering annually', { ...profile, profileEventId: undefined }],
    ['another event', { ...eventProfile, profileEventId: 'event-2' }],
  ])('refuses a response for %s before writing', async (_label, current) => {
    const write = createProfileApiWrite('auth-1', eventProfile, { bio: 'hi' });
    vi.mocked(api.get).mockResolvedValue(current);
    await expect(executeProfileApiWrite(write)).rejects.toThrow('does not match the event');
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('profile requests check the replay generation and account', () => {
  it('hands each PATCH the account and cancellation check, so a cleared queue stops the second', async () => {
    const eventProfile: MemberProfile = { ...profile, profileYear: null, profileEventId: 'event-1' };
    vi.mocked(api.get).mockResolvedValue(eventProfile);
    let current = true;
    const isCurrent = () => current;
    vi.mocked(api.patch).mockImplementation(async (_path, _body, options) => {
      if (options?.isCurrent && !options.isCurrent()) throw new Error('cancelled in client');
      current = false; // the queue is cleared while the first request is in flight
      return { success: true };
    });
    const write = createProfileApiWrite('auth-1', eventProfile, { bio: 'hi', yearsAttended: [2024] });
    await expect(executeProfileApiWrite(write, isCurrent)).rejects.toThrow('cancelled in client');
    for (const call of vi.mocked(api.patch).mock.calls) {
      expect(call[2]).toEqual({ expectedAuthUserId: 'auth-1', isCurrent });
    }
  });
});
