import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { hasCampYearFields, toProfilePatch } from '@/lib/services/profile-payload';

// The main profile editor in a year with several events and none picked (playa-0i3qp.11.4.19).
const m = vi.hoisted(() => ({ save: vi.fn(), profile: vi.fn() }));
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ data: m.profile(), isLoading: false, error: null, refetch: vi.fn(), dataUpdatedAt: 0 }),
  useUpdateProfile: () => ({ mutateAsync: m.save, isPending: false }),
}));
vi.mock('@/hooks/use-profile-photo', () => ({
  useUploadProfilePhoto: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemoveProfilePhoto: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('expo-router', () => ({ router: { back: vi.fn() } }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
vi.mock('@/components/directory-profile-card', () => ({ DirectoryProfileCard: () => null }));
vi.mock('@/components/forms/BirthdayField', () => ({ default: () => null }));
vi.mock('@/components/last-updated-label', () => ({ LastUpdatedLabel: () => null }));
vi.mock('@/components/ui/query-error-state', () => ({ QueryErrorState: () => null }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('react-native-paper', () => {
  const Content = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Button = ({ children, onPress, disabled }: { children?: ReactNode; onPress?: () => void; disabled?: boolean }) => (
    <button type="button" onClick={onPress} disabled={disabled}>
      {children}
    </button>
  );
  const TextInput = Object.assign(
    ({ label, value, onChangeText }: { label: string; value: string; onChangeText?: (value: string) => void }) => (
      <input aria-label={label} value={value ?? ''} onChange={(event) => onChangeText?.(event.target.value)} />
    ),
    { Icon: () => null, Affix: () => null },
  );
  const Card = Object.assign(Content, { Content, Title: Content, Actions: Content });
  const Dialog = Object.assign(Content, { Content, Title: Content, Actions: Content });
  const List = { Item: Content, Section: Content, Accordion: Content };
  const Avatar = { Image: () => null, Text: () => null, Icon: () => null };
  return {
    ActivityIndicator: () => null,
    Avatar,
    Button,
    Card,
    Chip: Button,
    Dialog,
    List,
    Portal: Content,
    Switch: () => null,
    Text: Content,
    TextInput,
    useTheme: () => ({ colors: {} }),
  };
});
vi.mock('react-native', async (original) => {
  const Content = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { ...(await original<typeof import('react-native')>()), View: Content, ScrollView: Content, Pressable: Content };
});

import EditProfileScreen from '@/app/(member)/profile/edit';

const base = { id: 'me', firstName: 'Ada', lastName: 'L', phone: '555', cookOrCleanPreference: undefined };
beforeEach(() => {
  vi.resetAllMocks();
  m.save.mockResolvedValue({ queued: false });
});

it('saves a profile-only read with no camp-year field and hides cook or clean', async () => {
  m.profile.mockReturnValue({ ...base, profileScope: 'profile', profileYear: null });
  render(<EditProfileScreen />);
  expect(screen.queryByText('Cook or Clean?')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  const patch = toProfilePatch(m.save.mock.calls[0][0]);
  expect(patch).not.toHaveProperty('cookOrCleanPreference');
  expect(hasCampYearFields(patch)).toBe(false);
});

it('keeps cook or clean on every other read', async () => {
  m.profile.mockReturnValue({ ...base, profileYear: 2030 });
  render(<EditProfileScreen />);
  expect(screen.getByText('Cook or Clean?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  expect(m.save.mock.calls[0][0]).toHaveProperty('cookOrCleanPreference', '');
});
