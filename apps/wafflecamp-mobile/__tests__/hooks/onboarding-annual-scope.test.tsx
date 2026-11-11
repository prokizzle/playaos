/**
 * Onboarding reads and writes the annual profile, never the picked event (#2448 review,
 * playa-0i3qp.11.4.7). An event the member has no participation in reads a null year and
 * attendance; gating on it would hold a member at a disabled AttendanceGate.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWrapper } from './test-utils';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('@/lib/offline/network', () => ({ getIsOnline: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/offline/mutation-queue', () => ({ enqueueOfflineMutation: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: { auth: { getSession: vi.fn() } },
}));
vi.mock('@/hooks/use-documents', () => ({
  useDocuments: () => ({ data: { documents: [] }, isLoading: false, isError: false }),
}));
vi.mock('@/stores/auth-store', () => {
  const state = { session: { user: { id: 'user-1' } } };
  const useAuthStore = (selector: (s: typeof state) => unknown) => selector(state);
  return { useAuthStore: Object.assign(useAuthStore, { getState: () => state }) };
});

import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { useUpdateCampYear } from '@/hooks/use-profile';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { useEventScopeStore } from '@/stores/event-scope-store';
import type { MemberProfile } from '@/types/member';

const EVENT = 'event-without-me';
const base: MemberProfile = {
  id: 'profile-1',
  name: 'Alice',
  phone: '555-0100',
  emergencyContactName: 'Bob',
  emergencyContactPhone: '555-0101',
  dietaryRestrictions: ['vegan'],
  tshirtSize: 'M',
  transportMode: 'rv',
  profileBackend: 'playaos',
  profileWriteVersion: 1,
};
/** The annual row: the member is registered for the year. */
const annual: MemberProfile = { ...base, profileYear: 2026, attendanceResponse: 'attending' };
/** The picked event, which the member has no participation in. */
const eventRead: MemberProfile = {
  ...base,
  profileYear: null,
  profileEventId: EVENT,
  attendanceResponse: undefined,
};

function serve(annualProfile: MemberProfile) {
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/api/member/notifications') return { topics: [] };
    if (path === '/api/member/preferences') return { emailMarketingOptIn: false };
    if (path === `/api/member/profile?eventId=${EVENT}`) return eventRead;
    if (path === '/api/member/profile') return annualProfile;
    throw new Error(`unexpected GET ${path}`);
  });
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.patch).mockReset().mockResolvedValue({ success: true });
  vi.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: 'user-1' } } },
    error: null,
  } as never);
  useEventScopeStore.setState({ selectedEventId: EVENT });
});
afterEach(() => useEventScopeStore.setState({ selectedEventId: null }));

describe('onboarding with an event picked that the member is not in', () => {
  it('reaches the member screens from the annual profile', async () => {
    serve(annual);
    const { result } = renderHook(useOnboardingStatus, { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.currentGate).toBe('complete');
    expect(api.get).not.toHaveBeenCalledWith(`/api/member/profile?eventId=${EVENT}`, expect.anything());
  });

  it('shows the attendance gate with the annual year, so its buttons can answer', async () => {
    serve({ ...annual, attendanceResponse: undefined });
    const { result } = renderHook(useOnboardingStatus, { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.currentGate).toBe('attendance');
    // AttendanceGate enables its buttons only for an integer year.
    expect(result.current.profile?.profileYear).toBe(2026);
  });

  it("saves the gate's answer to the annual row, not the picked event", async () => {
    serve({ ...annual, attendanceResponse: undefined });
    const { result } = renderHook(useUpdateCampYear, { wrapper: createWrapper() });
    await act(async () => {
      await result.current.mutateAsync({ attendanceResponse: 'attending' });
    });
    expect(api.patch).toHaveBeenCalledWith(
      '/api/member/profile',
      {
        attendanceResponse: 'attending',
        year: 2026,
        expectedProfileId: 'profile-1',
        expectedBackend: 'playaos',
      },
      expect.objectContaining({ expectedAuthUserId: 'user-1' }),
    );
  });
});
