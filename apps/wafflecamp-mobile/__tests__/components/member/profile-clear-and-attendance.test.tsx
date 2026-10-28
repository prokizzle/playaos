import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { toProfilePatch } from '@/lib/services/profile-payload';

const m = vi.hoisted(() => ({ save: vi.fn(), profile: vi.fn(), toast: vi.fn(), queue: vi.fn(), subscribe: vi.fn() }));
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ data: m.profile(), isLoading: false }),
  useUpdateProfile: () => ({ mutateAsync: m.save, isPending: false }),
  useUpdateCampYear: () => ({ mutateAsync: m.save, isPending: false }),
}));
vi.mock('@/lib/offline/mutation-queue', () => ({ getQueuedOfflineMutations: m.queue, subscribeOfflineMutationQueue: m.subscribe }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test' }));
vi.mock('@/stores/auth-store', () => ({ selectSessionUserIdOrEmpty: (state: { session: { user: { id: string } } }) => state.session.user.id, useAuthStore: (select: (state: unknown) => string) => select({ session: { user: { id: 'me' } } }) }));
vi.mock('@/hooks/use-sign-out', () => ({ signOut: vi.fn() }));
vi.mock('expo-router', () => ({ router: { back: vi.fn() } }));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: Object.assign((selector: (state: { showToast: typeof m.toast }) => unknown) => selector({ showToast: m.toast }), { getState: () => ({ showToast: m.toast }) }),
}));
vi.mock('react-native-paper', () => {
  const Content = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Button = ({ children, onPress, disabled }: { children?: ReactNode; onPress?: () => void; disabled?: boolean }) => <button type="button" onClick={onPress} disabled={disabled}>{children}</button>;
  const TextInput = Object.assign(({ label, value, onChangeText }: { label: string; value: string; onChangeText?: (value: string) => void }) => <input aria-label={label} value={value} onChange={(event) => onChangeText?.(event.target.value)} />, { Icon: () => null });
  return { Button, Chip: Button, Text: Content, TextInput, ActivityIndicator: () => null, useTheme: () => ({ colors: {} }) };
});
vi.mock('react-native', async (original) => {
  const Content = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { ...await original<typeof import('react-native')>(), View: Content, ScrollView: Content, Pressable: Content };
});
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children?: ReactNode }) => <div>{children}</div> }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));

import ContainerShippingScreen from '@/app/(member)/camp-info/container-shipping';
import TransportScreen from '@/app/(member)/camp-info/transport';
import { AttendanceGate } from '@/components/onboarding/attendance-gate';

const gateProfile = { id: 'me', profileYear: 2030, profileBackend: 'legacy' as const };
beforeEach(() => {
  vi.resetAllMocks();
  m.save.mockResolvedValue({ queued: false });
  m.queue.mockReturnValue([]);
  m.subscribe.mockReturnValue(() => {});
  m.profile.mockReturnValue({ id: 'me', transportMode: 'burner_bus', burnerBusArrivalTime: '09:00', containerService: 'Carrier', containerItemCount: 3, containerShippingNotes: 'Cooler' });
});
it('carries explicit container clears through the form and PATCH mapper', async () => {
  render(<ContainerShippingScreen />);
  for (const label of ['Container Service', 'Number of Items', 'Item Description']) fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  expect(toProfilePatch(m.save.mock.calls[0][0])).toEqual({ containerService: null, containerItemCount: null, containerShippingNotes: null });
});
it('carries an existing transport time clear through the save path', async () => {
  render(<TransportScreen />);
  fireEvent.change(screen.getByLabelText('Burner Bus Arrival Time'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  expect(toProfilePatch(m.save.mock.calls[0][0])).toMatchObject({ burnerBusArrivalTime: null });
});
it('shows pending attendance and prevents duplicate queued submissions', async () => {
  m.save.mockResolvedValue({ queued: true });
  render(<AttendanceGate profile={gateProfile} />);
  const button = screen.getByRole('button', { name: "Yes, I'm attending!" });
  fireEvent.click(button);
  await screen.findByText('Your response is queued. It will sync when you’re online.');
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(m.save).toHaveBeenCalledOnce();
});
it('permits attendance retry after a failed save', async () => {
  m.save.mockRejectedValueOnce(new Error('Unavailable'));
  render(<AttendanceGate profile={gateProfile} />);
  const button = screen.getByRole('button', { name: "Yes, I'm attending!" });
  fireEvent.click(button);
  await waitFor(() => expect(m.toast).toHaveBeenCalled());
  expect((button as HTMLButtonElement).disabled).toBe(false);
});
it('does not claim a confirmed response is queued', async () => {
  render(<AttendanceGate profile={gateProfile} />);
  fireEvent.click(screen.getByRole('button', { name: "Yes, I'm attending!" }));
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  expect(screen.queryByText('Your response is queued. It will sync when you’re online.')).toBeNull();
});

it('uses the loaded server year rather than the device year', () => {
  render(<AttendanceGate profile={gateProfile} />);
  expect(screen.getByText(/Waffles & House 2030/)).toBeTruthy();
});
it('does not guess a year or allow attendance writes when its target is missing', () => {
  render(<AttendanceGate profile={{ id: 'me' }} />);
  expect(screen.getByText(/couldn’t load the camp year/)).toBeTruthy();
  const button = screen.getByRole('button', { name: "Yes, I'm attending!" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(m.save).not.toHaveBeenCalled();
});
it('restores matching persisted attendance and follows individual queue removal', () => {
  m.queue.mockReturnValue([{ kind: 'profile-api-v1', payload: { authUserId: 'me', profileId: 'me', backend: 'legacy', apiBaseUrl: 'https://api.test', year: 2030, patch: { attendanceResponse: 'attending' } } }]);
  render(<AttendanceGate profile={gateProfile} />);
  const button = screen.getByRole('button', { name: "Yes, I'm attending!" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  m.queue.mockReturnValue([]);
  act(() => m.subscribe.mock.calls[0][0]());
  expect((button as HTMLButtonElement).disabled).toBe(false);
});
it('does not treat another account’s pending response as this member’s response', () => {
  m.queue.mockReturnValue([{ kind: 'profile-api-v1', payload: { authUserId: 'other', profileId: 'me', backend: 'legacy', apiBaseUrl: 'https://api.test', year: 2030, patch: { attendanceResponse: 'attending' } } }]);
  render(<AttendanceGate profile={gateProfile} />);
  expect((screen.getByRole('button', { name: "Yes, I'm attending!" }) as HTMLButtonElement).disabled).toBe(false);
});

it('ignores malformed pending entries when restoring attendance state', () => {
  m.queue.mockReturnValue([null, { kind: 'profile-api-v1' }, { kind: 'profile-api-v1', payload: { authUserId: 'me', profileId: 'me', backend: 'legacy', apiBaseUrl: 'https://api.test', year: 2030, patch: null } }]);
  render(<AttendanceGate profile={gateProfile} />);
  expect((screen.getByRole('button', { name: "Yes, I'm attending!" }) as HTMLButtonElement).disabled).toBe(false);
});
