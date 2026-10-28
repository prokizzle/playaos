import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Animated } from 'react-native';
import type { DashboardResponse } from '@/types/member';

const m = vi.hoisted(() => ({ directory: vi.fn(), shifts: vi.fn(), shiftsRefresh: vi.fn(), dashboard: vi.fn(), profile: vi.fn(), dates: vi.fn(), inbox: vi.fn(), dashRefresh: vi.fn(), profileRefresh: vi.fn(), datesRefresh: vi.fn(), inboxRefresh: vi.fn() }));
vi.mock('@expo/vector-icons/MaterialCommunityIcons', () => ({ default: () => <span /> }));
vi.mock('@/hooks/use-shifts', () => ({ useMyShifts: m.shifts }));
vi.mock('@/hooks/use-directory', () => ({ useInfiniteDirectory: m.directory }));
vi.mock('expo-router', () => ({ router: { push: vi.fn(), setParams: vi.fn() } }));
vi.mock('@/lib/paper-fonts', () => ({ fontFamily: { display: { bold: 'display' } } }));
vi.mock('@/lib/browser', () => ({ openUrl: vi.fn() }));
vi.mock('@/hooks/use-dashboard', () => ({ useDashboard: m.dashboard }));
vi.mock('@/hooks/use-profile', () => ({ useProfile: m.profile }));
vi.mock('@/hooks/use-important-dates', () => ({ useImportantDates: m.dates }));
vi.mock('@/hooks/use-notifications', () => ({ useUnreadCount: m.inbox }));
vi.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => <span /> }));
vi.mock('react-native', async (original) => ({
  ...await original<typeof import('react-native')>(),
  ScrollView: ({ children, refreshControl }: { children?: ReactNode; refreshControl?: ReactNode }) => <div>{refreshControl}{children}</div>,
  RefreshControl: ({ onRefresh, refreshing }: { onRefresh: () => void; refreshing: boolean }) => <button type="button" onClick={onRefresh} disabled={refreshing}>Refresh home</button>,
}));
vi.mock('react-native-paper', () => {
  const Content = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    useTheme: () => ({ dark: false, colors: { background: '#fff', onSurface: '#000', onSurfaceVariant: '#333', outline: '#444', primary: '#555' } }),
    Button: ({ children, onPress }: { children?: ReactNode; onPress: () => void }) => <button type="button" onClick={onPress}>{children}</button>,
    Searchbar: Content, Text: Content, Surface: Content, Avatar: { Text: Content, Image: Content }, Badge: Content,
    ActivityIndicator: () => <div role="status">Loading</div>, ProgressBar: () => <span />,
    IconButton: () => <button type="button">Inbox</button>,
    TouchableRipple: ({ children, onPress }: { children?: ReactNode; onPress: () => void }) => <button type="button" onClick={onPress}>{children}</button>,
    Icon: () => <span />,
    List: { Item: ({ title, description }: { title: string; description: string }) => <div>{title}<p>{description}</p></div>, Icon: () => <span /> },
  };
});

import { MemberShellNavProvider } from '@/components/member/member-shell-nav-context';
import { CampScene } from '@/components/member/scenes/camp-scene';
import { PlanScene } from '@/components/member/scenes/plan-scene';
import { CrewScene } from '@/components/member/scenes/crew-scene';
import { HomeScene } from '@/components/member/scenes/home-scene';
import ReadinessScreen from '@/app/(member)/readiness';

const data: DashboardResponse = { profile: { id: 'me', name: 'Mooncat' }, unsignedDocumentsCount: 0, hasPaidBaseDues: false, upcomingShifts: [], importantDates: [], referralLink: '', failedSections: new Set(['documents']) };
beforeEach(() => {
  vi.resetAllMocks();
  m.shiftsRefresh.mockResolvedValue({});
  m.shifts.mockReturnValue({ data: { shifts: [] }, isLoading: false, error: null, refetch: m.shiftsRefresh });
  m.directory.mockReturnValue({ data: { pages: [{ members: [] }] }, isLoading: false, fetchNextPage: vi.fn(), refetch: vi.fn(), hasNextPage: false, isFetchingNextPage: false });
  vi.spyOn(Animated, 'loop').mockReturnValue({ start: vi.fn(), stop: vi.fn(), reset: vi.fn() });
  for (const refresh of [m.dashRefresh, m.profileRefresh, m.datesRefresh, m.inboxRefresh]) refresh.mockResolvedValue({});
  m.dashboard.mockReturnValue({ data, isLoading: false, error: null, dataUpdatedAt: 1000, refetch: m.dashRefresh });
  m.profile.mockReturnValue({ data: { id: 'me' }, isLoading: false, error: null, refetch: m.profileRefresh });
  m.dates.mockReturnValue({ data: [], error: null, refetch: m.datesRefresh });
  m.inbox.mockReturnValue({ data: 0, error: null, refetch: m.inboxRefresh });
});
afterEach(() => vi.restoreAllMocks());

it('shows unavailable document status rather than a success badge or invented balance/date', () => {
  render(<HomeScene />);
  expect(screen.getByText('Document status unavailable')).toBeTruthy();
  expect(screen.queryByText('Documents signed')).toBeNull();
  expect(screen.queryByText('$0.00 unpaid')).toBeNull();
  expect(screen.getByText('Check camp dues')).toBeTruthy();
  expect(screen.getByText('Burn date not confirmed')).toBeTruthy();
  expect(screen.getByText(/Preparation snapshot/)).toBeTruthy();
});
it('keeps resources and recovery visible when personal data is unavailable', () => {
  m.dashboard.mockReturnValue({ data: undefined, isLoading: false, error: new Error('failed'), refetch: m.dashRefresh });
  m.profile.mockReturnValue({ data: undefined, isLoading: false, error: new Error('failed'), refetch: m.profileRefresh });
  render(<HomeScene />);
  expect(screen.getByText('Read the Meownual')).toBeTruthy();
  expect(screen.getByText("Some preparation information couldn't load.")).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading' }));
  expect(m.dashRefresh).toHaveBeenCalledOnce(); expect(m.profileRefresh).toHaveBeenCalledOnce();
});
it('refreshes all four sources and releases the indicator after a rejected read settles', async () => {
  let release: (value: unknown) => void = () => {};
  m.datesRefresh.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  m.inboxRefresh.mockRejectedValueOnce(new Error('inbox failed'));
  render(<HomeScene />); const button = screen.getByRole('button', { name: 'Refresh home' });
  fireEvent.click(button);
  expect((button as HTMLButtonElement).disabled).toBe(true);
  for (const refresh of [m.dashRefresh, m.profileRefresh, m.datesRefresh, m.inboxRefresh]) expect(refresh).toHaveBeenCalledOnce();
  await act(async () => { release({}); });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
});
it('shows independent date and inbox failures', () => {
  m.dates.mockReturnValue({ data: [], error: new Error('dates failed'), refetch: m.datesRefresh });
  m.inbox.mockReturnValue({ data: undefined, error: new Error('inbox failed'), refetch: m.inboxRefresh });
  render(<HomeScene />);
  expect(screen.getByText("Camp dates couldn't refresh.")).toBeTruthy();
  expect(screen.getByText("Inbox count couldn't refresh.")).toBeTruthy();
});
it('readiness keeps failed documents unconfirmed', () => {
  render(<ReadinessScreen />);
  expect(screen.getByText('Document status unavailable')).toBeTruthy();
  expect(screen.queryByText('All signed')).toBeNull();
  expect(screen.getByText('0 of 4 confirmed · 1 unavailable')).toBeTruthy();
});
it('readiness provides recovery rather than an endless spinner after initial failure', () => {
  m.dashboard.mockReturnValue({ data: undefined, isLoading: false, error: new Error('failed'), refetch: m.dashRefresh });
  render(<ReadinessScreen />);
  expect(screen.getByText("Preparation information couldn't load.")).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading' }));
  expect(m.dashRefresh).toHaveBeenCalledOnce();
});

it('readiness confirms known completed requirements', () => {
  m.dashboard.mockReturnValue({ data: { ...data, profile: { ...data.profile, isAttendingThisYear: true }, hasPaidBaseDues: true, shelter: { id: 's', name: 'Cat House', type: 'rv' }, failedSections: new Set() }, isLoading: false, error: null, refetch: m.dashRefresh });
  render(<ReadinessScreen />);
  expect(screen.getByText('4 of 4 confirmed')).toBeTruthy();
  expect(screen.getByText('All signed')).toBeTruthy();
});
it('readiness requires refresh for unrecognized persisted status metadata', () => {
  m.dashboard.mockReturnValue({ data: JSON.parse(JSON.stringify(data)), isLoading: false, error: null, refetch: m.dashRefresh });
  render(<ReadinessScreen />);
  expect(screen.getByText('0 of 4 confirmed · 4 unavailable')).toBeTruthy();
});


it('groups camp resources and keeps completed destinations expandable', () => {
  m.dashboard.mockReturnValue({ data: { ...data, hasPaidBaseDues: true, failedSections: new Set() }, isLoading: false, error: null, refetch: m.dashRefresh });
  render(<HomeScene />);
  expect(screen.getByText('Next for you')).toBeTruthy();
  expect(screen.getByText('Around camp')).toBeTruthy();
  expect(screen.queryByText('Documents signed')).toBeNull();
  expect(screen.queryByText('Camp dues paid')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '2 completed · View' }));
  expect(screen.getByText('Documents signed')).toBeTruthy();
  expect(screen.getByText('Camp dues paid')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '2 completed · Hide' }));
  expect(screen.queryByText('Camp dues paid')).toBeNull();
});

it('keeps unknown work visible and never labels an absent preparation list complete', () => {
  m.dashboard.mockReturnValue({ data: undefined, isLoading: false, error: null, refetch: m.dashRefresh });
  m.profile.mockReturnValue({ data: undefined, isLoading: false, error: null, refetch: m.profileRefresh });
  render(<HomeScene />);
  expect(screen.queryByText(/completed ·/)).toBeNull();
  expect(screen.getByText('Around camp')).toBeTruthy();
});

it('separates unavailable personal commitments from preparation', () => {
  m.dashboard.mockReturnValue({ data: { ...data, failedSections: new Set(['shifts']) }, isLoading: false, error: null, refetch: m.dashRefresh });
  render(<HomeScene />);
  expect(screen.getByText('Coming up')).toBeTruthy();
  expect(screen.getByText('Shift information unavailable')).toBeTruthy();
});


it('shows only two real upcoming camp dates and opens Plan from the briefing', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 7, 15, 12));
  m.dates.mockReturnValue({ data: [
    { id: 'late', title: 'Burn Week', date: '2026-08-24', is_visible: true },
    { id: 'next', title: 'Camp packing day', date: '2026-08-20', is_visible: true },
    { id: 'today', title: 'Crew meeting', date: '2026-08-15', is_visible: true },
    { id: 'past', title: 'Old meeting', date: '2026-08-01', is_visible: true },
    { id: 'hidden', title: 'Hidden date', date: '2026-08-16', is_visible: false },
  ], error: null, refetch: m.datesRefresh });
  try {
    render(<HomeScene />);
    expect(screen.getByText('Coming up')).toBeTruthy();
    expect(screen.getAllByText('Camp date')).toHaveLength(2);
    expect(screen.getByText('Sat, Aug 15')).toBeTruthy();
    expect(screen.queryByText('Old meeting')).toBeNull();
    expect(screen.queryByText('Hidden date')).toBeNull();
    expect(screen.queryByText('Burn Week')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Camp date Crew meeting/ }));
    expect(router.setParams).toHaveBeenCalledWith({ tab: 'plan' });
  } finally { vi.useRealTimers(); }
});
it('retains cached camp dates alongside a refresh failure notice', () => {
  m.dates.mockReturnValue({ data: [{ id: 'future', title: 'Camp planning', date: '2099-08-15', is_visible: true }], error: new Error('offline'), refetch: m.datesRefresh });
  render(<HomeScene />);
  expect(screen.getByText('Camp planning')).toBeTruthy();
  expect(screen.getByText("Camp dates couldn't refresh.")).toBeTruthy();
});


it('selects Plan in the existing member shell without adding a route', () => {
  const goToPlanTab = vi.fn();
  m.dates.mockReturnValue({ data: [{ id: 'future', title: 'Crew meetup', date: '2099-08-15', is_visible: true }], error: null, refetch: m.datesRefresh });
  render(<MemberShellNavProvider value={{ goToPlanTab }}><HomeScene /></MemberShellNavProvider>);
  fireEvent.click(screen.getByRole('button', { name: /Camp date Crew meetup/ }));
  expect(goToPlanTab).toHaveBeenCalledOnce();
  expect(router.setParams).not.toHaveBeenCalled();
  expect(screen.getByText('Burn date not confirmed')).toBeTruthy();
  expect(screen.getByText('Camp horizon')).toBeTruthy();
});


it('keeps API member identity visible when the legacy preparation aggregate fails', () => {
  m.dashboard.mockReturnValue({ data: undefined, isLoading: false, error: new Error('legacy unavailable'), refetch: m.dashRefresh });
  m.profile.mockReturnValue({ data: { id: 'canonical-me', name: 'New Name', playaName: 'Waffle Wizard', homeCity: 'Oakland' }, isLoading: false, error: null, refetch: m.profileRefresh });
  render(<HomeScene />);
  expect(screen.getByText('Waffle Wizard')).toBeTruthy();
  expect(screen.getByText('Oakland')).toBeTruthy();
  expect(screen.getByText("Some preparation information couldn't load.")).toBeTruthy();
});
it('never substitutes stale legacy identity for an unavailable API profile', () => {
  m.profile.mockReturnValue({ data: undefined, isLoading: false, error: new Error('profile unavailable'), refetch: m.profileRefresh });
  render(<HomeScene />);
  expect(screen.getByText('Welcome back')).toBeTruthy();
  expect(screen.queryByText('Mooncat')).toBeNull();
});


it('shows Camp identity from the API without querying the legacy dashboard', () => {
  m.profile.mockReturnValue({ data: { id: 'me', name: 'Alex Cat', playaName: 'Disco', role: 'member' } });
  render(<CampScene />);
  expect(screen.getByText('Alex "Disco" Cat')).toBeTruthy();
  expect(m.dashboard).not.toHaveBeenCalled();
});
it('uses the API member city for Crew nearby filtering without querying the legacy dashboard', () => {
  m.profile.mockReturnValue({ data: { id: 'me', homeCity: 'Oakland' } });
  render(<CrewScene />);
  fireEvent.click(screen.getByRole('radio', { name: 'Near me' }));
  expect(m.directory).toHaveBeenLastCalledWith('', { homeCity: '%Oakland%' });
  expect(m.dashboard).not.toHaveBeenCalled();
});
it('omits nearby filtering when no member city is available', () => {
  m.profile.mockReturnValue({ data: undefined });
  render(<CrewScene />);
  expect(screen.queryByRole('radio', { name: 'Near me' })).toBeNull();
  expect(m.dashboard).not.toHaveBeenCalled();
});

it('shows failed initial crew reads as unavailable and offers retry', () => {
  const retry = vi.fn();
  m.directory.mockReturnValue({ error: new Error('Unavailable'), isLoading: false, refetch: retry });
  render(<CrewScene />);
  expect(screen.getByText('The Crew is unavailable.')).toBeTruthy();
  expect(screen.queryByText('No burners found')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry Crew' }));
  expect(retry).toHaveBeenCalledOnce();
});
it('labels retained crew pages when a refresh fails', () => {
  m.directory.mockReturnValue({ data: { pages: [{ members: [] }] }, error: new Error('Unavailable'), isLoading: false, refetch: vi.fn() });
  render(<CrewScene />);
  expect(screen.getByText('Couldn’t refresh the Crew. Showing saved campmates.')).toBeTruthy();
  expect(screen.queryByText('No burners found')).toBeNull();
});
it.each(['shifts', 'dates'] as const)('shows independent %s failure in Plan without claiming an empty calendar', (source) => {
  if (source === 'shifts') m.shifts.mockReturnValue({ error: new Error('Unavailable'), isLoading: false, refetch: m.shiftsRefresh });
  else m.dates.mockReturnValue({ error: new Error('Unavailable'), isLoading: false, refetch: m.datesRefresh });
  render(<PlanScene />);
  expect(screen.getByText(source === 'shifts' ? 'Your shifts are unavailable.' : 'Camp dates are unavailable.')).toBeTruthy();
  expect(screen.queryByText('No upcoming shifts or events')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: source === 'shifts' ? 'Retry shifts' : 'Retry camp dates' }));
  expect(source === 'shifts' ? m.shiftsRefresh : m.datesRefresh).toHaveBeenCalledOnce();
});
it('keeps loaded camp dates visible when shift reads fail', () => {
  m.shifts.mockReturnValue({ error: new Error('Unavailable'), isLoading: false, refetch: m.shiftsRefresh });
  m.dates.mockReturnValue({ data: [{ id: 'event', date: '2030-08-25', title: 'Camp welcome' }], isLoading: false, error: null, refetch: m.datesRefresh });
  render(<PlanScene />);
  expect(screen.getByText('Your shifts are unavailable.')).toBeTruthy();
  expect(screen.getByText('Camp welcome')).toBeTruthy();
});

it('settles both Plan refresh sources after one rejects', async () => {
  m.shiftsRefresh.mockRejectedValueOnce(new Error('Unavailable'));
  render(<PlanScene />);
  const refresh = screen.getByRole('button', { name: 'Refresh home' });
  fireEvent.click(refresh);
  await waitFor(() => expect((refresh as HTMLButtonElement).disabled).toBe(false));
  expect(m.datesRefresh).toHaveBeenCalledOnce();
});
