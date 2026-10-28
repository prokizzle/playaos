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
    });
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
