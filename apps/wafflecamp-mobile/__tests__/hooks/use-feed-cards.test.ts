import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { router } from 'expo-router';
import { openUrl } from '@/lib/browser';
import { isDashboardSectionUnavailable } from '@/lib/dashboard-status';
import type { DashboardResponse, MemberProfile } from '@/types/member';
import { useFeedCards } from '@/hooks/use-feed-cards';
import { useDashboard } from '@/hooks/use-dashboard';
import { useProfile } from '@/hooks/use-profile';

vi.mock('@/hooks/use-dashboard', () => ({ useDashboard: vi.fn() }));
vi.mock('@/hooks/use-profile', () => ({ useProfile: vi.fn() }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('@/lib/browser', () => ({ openUrl: vi.fn() }));

const dashboard: DashboardResponse = {
  profile: { id: 'member', name: 'Cat', isAttendingThisYear: true },
  hasPaidBaseDues: false, payment: { remaining: 150 }, upcomingShifts: [],
  unsignedDocumentsCount: 2, importantDates: [], referralLink: '', failedSections: new Set(),
};
const profile: MemberProfile = { id: 'member', emergencyContactName: 'Friend', emergencyContactPhone: '123', transportMode: 'driving', arrivalDate: '2026-08-20', departureDate: '2026-09-03', dietaryRestrictions: ['none'], tshirtSize: 'M', profilePhotoUrl: 'https://test/photo' };
const dashRefetch = vi.fn(); const profileRefetch = vi.fn();
function setup(data: DashboardResponse | undefined = dashboard, personal: MemberProfile | undefined = profile, dashError: Error | null = null, profileError: Error | null = null) {
  vi.mocked(useDashboard).mockReturnValue({ data, isLoading: false, error: dashError, refetch: dashRefetch } as unknown as ReturnType<typeof useDashboard>);
  vi.mocked(useProfile).mockReturnValue({ data: personal, isLoading: false, error: profileError, refetch: profileRefetch } as unknown as ReturnType<typeof useProfile>);
}
function cards() { return renderHook(() => useFeedCards()).result.current.cards; }
beforeEach(() => { vi.resetAllMocks(); dashRefetch.mockResolvedValue({}); profileRefetch.mockResolvedValue({}); setup(); });

describe('Home feed status', () => {
  it('preserves incomplete actions and their destinations', () => {
    const feed = cards();
    expect(feed.find(c => c.id === 'documents')).toMatchObject({ complete: false, title: 'Sign 2 documents' });
    expect(feed.find(c => c.id === 'dues')?.title).toBe('$150.00 unpaid');
    feed.find(c => c.id === 'documents')?.onPress(); expect(router.push).toHaveBeenCalledWith('/(member)/documents');
    feed.find(c => c.id === 'dues')?.onPress(); expect(router.push).toHaveBeenCalledWith('/(member)/pay-dues');
    feed.find(c => c.id === 'shelter')?.onPress(); expect(router.push).toHaveBeenCalledWith('/(member)/shelter');
    feed.find(c => c.id === 'camp-info')?.onPress(); expect(router.push).toHaveBeenCalledWith('/(member)/camp-info');
  });
  it('shows verified completion and sorts it after other content', () => {
    setup({ ...dashboard, unsignedDocumentsCount: 0, hasPaidBaseDues: true, shelter: { id: 's', name: 'Cat House', type: 'rv' } });
    const feed = cards();
    for (const id of ['documents', 'dues', 'shelter', 'camp-info']) expect(feed.find(c => c.id === id)?.complete).toBe(true);
    expect(feed[0].category).toBe('community');
  });
  it.each([['documents', 'documents'], ['payment', 'dues'], ['shelter', 'shelter']])('does not turn a failed %s read into completion', (section, id) => {
    setup({ ...dashboard, unsignedDocumentsCount: 0, hasPaidBaseDues: true, shelter: { id: 's', type: 'rv' }, failedSections: new Set([section]) });
    const card = cards().find(c => c.id === id);
    expect(card).toMatchObject({ complete: false, unavailable: true });
    expect(card?.title).toContain('unavailable');
  });
  it('does not fabricate a zero balance when the balance is missing', () => {
    setup({ ...dashboard, payment: undefined }); expect(cards().find(c => c.id === 'dues')?.title).toBe('Check camp dues');
    setup({ ...dashboard, payment: {} }); expect(cards().find(c => c.id === 'dues')?.title).toBe('Check camp dues');
  });
  it('keeps working sections and resources when profile fails', () => {
    setup(dashboard, undefined, null, new Error('profile failed'));
    const feed = renderHook(() => useFeedCards()).result.current;
    expect(feed.error?.message).toBe('profile failed');
    expect(feed.cards.some(c => c.id === 'documents')).toBe(true);
    expect(feed.cards.some(c => c.id === 'camp-info')).toBe(false);
    expect(feed.cards.filter(c => c.category === 'community')).toHaveLength(3);
  });
  it('keeps resources when the dashboard is unavailable', () => {
    vi.mocked(useDashboard).mockReturnValue({ data: undefined, isLoading: true, error: null, refetch: dashRefetch } as unknown as ReturnType<typeof useDashboard>);
    expect(cards()).toHaveLength(3);
    vi.mocked(useDashboard).mockReturnValue({ data: undefined, isLoading: false, error: new Error('dashboard failed'), refetch: dashRefetch } as unknown as ReturnType<typeof useDashboard>);
    expect(cards()).toHaveLength(3);
  });
  it('marks cached aggregate statuses unavailable after a failed refresh', () => {
    setup(dashboard, profile, new Error('refresh failed'));
    expect(cards().filter(c => ['documents', 'dues', 'shelter'].includes(c.id)).every(c => c.unavailable)).toBe(true);
  });
  it('requires refresh when persisted Set metadata has lost its type', () => {
    const cached = JSON.parse(JSON.stringify({ ...dashboard, failedSections: new Set(['documents']) })) as DashboardResponse;
    setup(cached); expect(cards().find(c => c.id === 'documents')?.unavailable).toBe(true);
    expect(isDashboardSectionUnavailable(undefined, null, 'payment')).toBe(true);
  });
  it('opens Plan for a valid next shift and hides failed shift data', () => {
    const data = { ...dashboard, upcomingShifts: [{ id: 'shift', date: '2026-08-25', startTime: '10:00', endTime: '12:00' }] };
    setup(data); const card = cards().find(c => c.id === 'shift-shift');
    expect(card?.title).toBe('Shift assigned'); card?.onPress();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(member)', params: { tab: 'plan' } });
    setup({ ...data, failedSections: new Set(['shifts']) }); expect(cards().find(c => c.id === 'shift-shift')).toBeUndefined();
    const unavailable = cards().find(c => c.id === 'shifts-unavailable');
    expect(unavailable?.unavailable).toBe(true); unavailable?.onPress();
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/(member)', params: { tab: 'plan' } });
  });
  it('shows incomplete profile details without changing their requirement rules', () => {
    setup(dashboard, { id: 'member' }); const card = cards().find(c => c.id === 'camp-info');
    expect(card).toMatchObject({ complete: false, title: '6 items remaining' });
    expect(card?.subtitle).toContain('+3 more');
  });
  it('keeps community destinations usable', () => {
    for (const card of cards().filter(c => c.category === 'community')) card.onPress();
    expect(openUrl).toHaveBeenCalledTimes(2); expect(router.push).toHaveBeenCalledWith('/(member)/documents');
  });
  it('refreshes both dependencies and waits for rejection without dropping the other read', async () => {
    dashRefetch.mockRejectedValueOnce(new Error('failed'));
    let release: (value: unknown) => void = () => {};
    profileRefetch.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const { result } = renderHook(() => useFeedCards()); const refresh = result.current.refetch();
    expect(profileRefetch).toHaveBeenCalledOnce(); release({});
    const settled = await refresh; expect(settled.map(value => value.status)).toEqual(['rejected', 'fulfilled']);
  });
});

it('keeps dashboard content while the separate profile read is still loading', () => {
  vi.mocked(useProfile).mockReturnValue({ data: undefined, isLoading: true, error: null, refetch: profileRefetch } as unknown as ReturnType<typeof useProfile>);
  const feed = renderHook(() => useFeedCards()).result.current;
  expect(feed.isLoading).toBe(true);
  expect(feed.cards.some(card => card.id === 'documents')).toBe(true);
  expect(feed.cards.some(card => card.id === 'camp-info')).toBe(false);
});
