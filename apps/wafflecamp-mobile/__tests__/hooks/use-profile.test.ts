import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { createTestQueryClient } from './test-utils';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

vi.mock('@/lib/offline/network', () => ({ getIsOnline: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/offline/mutation-queue', () => ({ enqueueOfflineMutation: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), patch: vi.fn().mockResolvedValue({ success: true }) } }));

vi.mock('@/lib/supabase', () => {
  const single = vi.fn().mockResolvedValue({ data: {}, error: null });
  const selectAfterUpdate = vi.fn().mockReturnValue({ single, maybeSingle: single });
  const eqAfterUpdate = vi.fn().mockReturnValue({ select: selectAfterUpdate, single });
  const updateFn = vi.fn().mockReturnValue({ eq: eqAfterUpdate });

  const eqAfterSelect = vi.fn().mockReturnValue({ single, maybeSingle: single });
  const selectFn = vi.fn().mockReturnValue({ eq: eqAfterSelect });

  return {
    apiBaseUrl: 'https://api.test',
    supabase: {
      auth: { getSession: vi.fn() },
      from: vi.fn().mockReturnValue({
        select: selectFn,
        update: updateFn,
      }),
    },
    supabaseUrl: 'https://supabase.test',
  };
});

vi.mock('@/lib/queries/profiles', () => ({
  getMyProfile: vi.fn().mockResolvedValue({ data: { id: '1' }, error: null }),
  updateMyProfile: vi.fn().mockResolvedValue({ data: { id: '1' }, error: null }),
  upsertMyCampYear: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock('@/stores/auth-store', () => {
  // lib/event-scope reads the session with getState(); mirror whatever the hook mock returns.
  const useAuthStore = vi.fn((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  return {
    useAuthStore: Object.assign(useAuthStore, {
      getState: () => useAuthStore((state: unknown) => state) ?? { session: null },
    }),
  };
});

import { api } from '@/lib/api';
import { getIsOnline } from '@/lib/offline/network';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import type { MemberProfile } from '@/types/member';
import { supabase } from '@/lib/supabase';
import { updateMyProfile, upsertMyCampYear } from '@/lib/queries/profiles';
import { useAuthStore } from '@/stores/auth-store';
import {
  useUpdateProfile,
  useUpdateCampYear,
  useUpdateNotificationPrefs,
  useUpdateEmailMarketingOptIn,
  profileQueryOptions,
} from '@/hooks/use-profile';

const mockUseAuthStore = vi.mocked(useAuthStore);

function setAuthUser() {
  mockUseAuthStore.mockImplementation((selector: any) =>
    selector({ session: { user: { id: 'user-1' } } }),
  );
}

function setAuthNull() {
  mockUseAuthStore.mockImplementation((selector: any) =>
    selector({ session: null }),
  );
}

describe('useUpdateNotificationPrefs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.patch).mockReset().mockResolvedValue({ success: true });
    setAuthUser();
  });

  it('updates notification preferences through the authenticated API and invalidates profile query', async () => {
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateNotificationPrefs(), { wrapper });

    const prefs = {
      shift_reminders: true,
      event_updates: false,
      camp_announcements: true,
      payment_reminders: false,
      document_requests: true,
    };

    await act(async () => {
      result.current.mutate(prefs);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.patch).toHaveBeenCalledWith('/api/member/notifications', prefs);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['profile', 'api-v1', 'user-1', 'https://api.test'] });
  });

  it('throws when user is not authenticated', async () => {
    setAuthNull();

    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateNotificationPrefs(), { wrapper });

    const prefs = {
      shift_reminders: true,
      event_updates: true,
      camp_announcements: true,
      payment_reminders: true,
      document_requests: true,
    };

    await act(async () => {
      result.current.mutate(prefs);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Not authenticated');
  });

  it('surfaces rejected notification preference writes', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(new Error('Update failed'));

    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateNotificationPrefs(), { wrapper });

    await act(async () => {
      result.current.mutate({
        shift_reminders: true,
        event_updates: true,
        camp_announcements: true,
        payment_reminders: true,
        document_requests: true,
      });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe('useUpdateEmailMarketingOptIn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.patch).mockReset().mockResolvedValue({ success: true });
    setAuthUser();
  });

  it('sends opt-in to the server rather than choosing its consent timestamp', async () => {
    vi.mocked(updateMyProfile).mockResolvedValue({ data: { id: '1' }, error: null } as any);

    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateEmailMarketingOptIn(), { wrapper });

    await act(async () => {
      result.current.mutate(true);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.patch).toHaveBeenCalledWith('/api/member/preferences', { emailMarketingOptIn: true });
    expect(updateMyProfile).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['profile', 'api-v1', 'user-1', 'https://api.test'] });
  });

  it('sends opt-out to the server rather than choosing its consent timestamp', async () => {
    vi.mocked(updateMyProfile).mockResolvedValue({ data: { id: '1' }, error: null } as any);

    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateEmailMarketingOptIn(), { wrapper });

    await act(async () => {
      result.current.mutate(false);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.patch).toHaveBeenCalledWith('/api/member/preferences', { emailMarketingOptIn: false });
    expect(updateMyProfile).not.toHaveBeenCalled();
  });

  it('throws when user is not authenticated', async () => {
    setAuthNull();

    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateEmailMarketingOptIn(), { wrapper });

    await act(async () => {
      result.current.mutate(true);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Not authenticated');
  });

  it('surfaces rejected consent writes', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(new Error('Request rejected'));

    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useUpdateEmailMarketingOptIn(), { wrapper });

    await act(async () => {
      result.current.mutate(true);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

const writeProfile: MemberProfile = {
  id: 'canonical-profile', profileYear: 2030, profileBackend: 'playaos', profileWriteVersion: 1, profileApiBaseUrl: 'https://api.test',
};

describe.each([useUpdateProfile, useUpdateCampYear])('member API profile saves: %s', (useSave) => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAuthUser();
    vi.mocked(getIsOnline).mockResolvedValue(true);
    vi.mocked(api.get).mockReset().mockResolvedValue(writeProfile);
    vi.mocked(api.patch).mockReset().mockResolvedValue({ success: true });
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null } as never);
  });

  function setup(profile = writeProfile) {
    const client = createTestQueryClient();
    client.setQueryData(['profile', 'api-v1', 'user-1', 'https://api.test', null], profile);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    return { ...renderHook(() => useSave(), { wrapper }), invalidate };
  }

  it('saves profile, attendance history and clears together with the server-selected year', async () => {
    const { result, invalidate } = setup();
    await act(async () => {
      await result.current.mutateAsync({ firstName: 'Alice', yearsAttended: [],
        attendanceResponse: 'not_attending', burnerAirArrivalDate: '', isStrike: false });
    });
    expect(api.patch).toHaveBeenCalledWith('/api/member/profile', {
      firstName: 'Alice', yearsAttended: [], attendanceResponse: 'not_attending',
      burnerAirArrivalDate: null, isStrike: false, year: 2030,
      expectedProfileId: 'canonical-profile', expectedBackend: 'playaos',
    }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
    expect(updateMyProfile).not.toHaveBeenCalled();
    expect(upsertMyCampYear).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['profile', 'api-v1', 'user-1', 'https://api.test'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['gates'] });
  });

  it('queues one bound write including history while offline, without direct writes or confirmation invalidation', async () => {
    vi.mocked(getIsOnline).mockResolvedValue(false);
    const { result, invalidate } = setup();
    await act(async () => { await result.current.mutateAsync({ yearsAttended: [2025], phone: '' }); });
    expect(enqueueOfflineMutation).toHaveBeenCalledWith({ kind: 'profile-api-v1', payload: {
      authUserId: 'user-1', profileId: 'canonical-profile', backend: 'playaos',
      apiBaseUrl: 'https://api.test', year: 2030, patch: { yearsAttended: [2025], phone: null },
    } });
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
    expect(updateMyProfile).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('queues at once while React Query is offline, instead of pausing until reconnect', async () => {
    vi.mocked(getIsOnline).mockResolvedValue(false);
    onlineManager.setOnline(false);
    try {
      const { result } = setup();
      act(() => result.current.mutate({ phone: '' }));
      // A paused mutation would never reach the queue; waitFor fails instead of hanging the test.
      await waitFor(() => expect(enqueueOfflineMutation).toHaveBeenCalledTimes(1));
      expect(result.current.isPaused).toBe(false);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('rejects older host metadata offline instead of guessing a year', async () => {
    vi.mocked(getIsOnline).mockResolvedValue(false);
    const { result } = setup({ id: 'legacy-profile' });
    await act(async () => { await expect(result.current.mutateAsync({ bio: 'hello' })).rejects.toThrow('Load your profile'); });
    expect(enqueueOfflineMutation).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('refuses an offline profile cache from a different API host', async () => {
    vi.mocked(getIsOnline).mockResolvedValue(false);
    const { result } = setup({ ...writeProfile, profileApiBaseUrl: 'https://old.test' });
    await act(async () => { await expect(result.current.mutateAsync({ bio: 'hello' })).rejects.toThrow('Load your profile'); });
    expect(enqueueOfflineMutation).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('reports API failures and does not invalidate as success', async () => {
    vi.mocked(api.patch).mockRejectedValue(new Error('Save failed'));
    const { result, invalidate } = setup();
    await act(async () => { await expect(result.current.mutateAsync({ bio: 'hello' })).rejects.toThrow('Save failed'); });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('rejects saves after the account changes', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'other' } } }, error: null } as never);
    const { result } = setup();
    await act(async () => { await expect(result.current.mutateAsync({ bio: 'hello' })).rejects.toThrow('account'); });
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated saves', async () => {
    setAuthNull();
    const { result } = setup();
    await act(async () => { await expect(result.current.mutateAsync({ bio: 'hello' })).rejects.toThrow('Not authenticated'); });
    expect(api.patch).not.toHaveBeenCalled();
  });
});

/* ================================================================== */
/*  profileQueryOptions — transport mode sanitization                   */
/* ================================================================== */

describe('profileQueryOptions member API reads', () => {
  const profile = {
    id: 'u1', firstName: 'Jane', lastName: 'Doe', playaName: 'Spark',
    profilePhotoUrl: 'https://canonical.supabase.co/storage/v1/object/public/photos/jane.jpg',
    profileYear: 2030,
    profileBackend: 'playaos',
    yearsAttended: [2025], attendanceResponse: 'attending',
    transportMode: 'personal_vehicle', departureTransportMode: 'burner_air',
    burnerAirDepartureDate: '2027-09-06', burnerAirDepartureTime: '14:30',
  };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockReset().mockImplementation(async (path) => {
      if (path === '/api/member/profile') return profile;
      if (path === '/api/member/preferences') return { emailMarketingOptIn: true };
      return { topics: [
        { id: 'shift_reminders', enabled: false }, { id: 'event_updates', enabled: true },
        { id: 'camp_announcements', enabled: false }, { id: 'payment_reminders', enabled: true },
        { id: 'document_requests', enabled: false },
      ] };
    });
  });

  it('uses authenticated endpoints, preserves canonical identity, history and storage URL, and merges consent/preferences', async () => {
    const queryClient = createTestQueryClient();
    const result = await queryClient.fetchQuery(profileQueryOptions('u1'));
    expect(result.profileYear).toBe(2030);
    expect(result.profileBackend).toBe('playaos');
    expect(result.profileApiBaseUrl).toBe('https://api.test');
    expect(result).toMatchObject({
      ...profile, emailMarketingOptIn: true,
      pushNotificationPrefs: { shift_reminders: false, event_updates: true, camp_announcements: false,
        payment_reminders: true, document_requests: false },
    });
    expect(api.get).toHaveBeenCalledWith('/api/member/profile', expect.any(Object));
    expect(api.get).toHaveBeenCalledWith('/api/member/notifications');
    expect(api.get).toHaveBeenCalledWith('/api/member/preferences');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it.each(['driving', 'flying', null])('sanitizes a stale or unset transport mode: %s', async (mode) => {
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === '/api/member/profile') return { ...profile, transportMode: mode, departureTransportMode: mode };
      if (path === '/api/member/preferences') return { emailMarketingOptIn: false };
      return { topics: [] };
    });
    const result = await createTestQueryClient().fetchQuery(profileQueryOptions('u1'));
    expect(result.transportMode).toBeUndefined();
    expect(result.departureTransportMode).toBeUndefined();
    expect(result.emailMarketingOptIn).toBe(false);
    expect(result.pushNotificationPrefs?.shift_reminders).toBe(true);
  });

  it.each(['/api/member/profile', '/api/member/preferences', '/api/member/notifications'])(
    'does not replace a failed authenticated read with legacy data or fabricated consent: %s', async (failedPath) => {
      vi.mocked(api.get).mockImplementation(async (path) => {
        if (path === failedPath) throw new Error('API unavailable');
        if (path === '/api/member/profile') return profile;
        if (path === '/api/member/preferences') return { emailMarketingOptIn: true };
        return { topics: [] };
      });
      const queryClient = createTestQueryClient();
      await expect(queryClient.fetchQuery(profileQueryOptions('u1'))).rejects.toThrow('API unavailable');
      expect(queryClient.getQueryData(['profile', 'api-v1', 'u1', 'https://api.test'])).toBeUndefined();
      expect(supabase.from).not.toHaveBeenCalled();
    },
  );
});
