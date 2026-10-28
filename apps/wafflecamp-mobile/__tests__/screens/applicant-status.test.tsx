import type { PropsWithChildren } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { signOut, handoff, showToast, captureException } = vi.hoisted(() => ({
  signOut: vi.fn(), handoff: vi.fn(), showToast: vi.fn(), captureException: vi.fn(),
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('react-native-paper', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  const Dialog = Object.assign(({ children, visible }: PropsWithChildren<{ visible: boolean }>) => visible ? <div>{children}</div> : null,
    { Title: Container, Content: Container, Actions: Container });
  return {
    Button: ({ children, onPress }: PropsWithChildren<{ onPress?: () => void }>) => <button type="button" onClick={onPress}>{children}</button>,
    Card: Object.assign(Container, { Title: Container, Content: Container }),
    Dialog, Portal: Container, Text: Container, ActivityIndicator: () => null,
    useTheme: () => ({ colors: { background: '#fff', onSurfaceVariant: '#555', error: '#c00' } }),
  };
});
vi.mock('@/components/forms/NoticeCard', () => ({ default: () => null }));
vi.mock('@/components/ui/query-error-state', () => ({ QueryErrorState: () => null }));
vi.mock('@/lib/content/status-imagery', () => ({ STATUS_IMAGES: { none: 'placeholder' } }));
vi.mock('@/hooks/use-application', () => ({ useApplication: () => ({ data: { application: null }, isLoading: false }) }));
vi.mock('@/hooks/use-delete-account', () => ({ useDeleteAccount: () => ({ mutateAsync: handoff, isPending: false }) }));
vi.mock('@/hooks/use-sign-out', () => ({ signOut }));
vi.mock('@/lib/logger', () => ({ logger: { captureException } }));
vi.mock('@/stores/toast-store', () => ({ useToastStore: (select: (state: { showToast: typeof showToast }) => unknown) => select({ showToast }) }));

import ApplicationStatusScreen from '@/app/(applicant)/status';

beforeEach(() => {
  vi.clearAllMocks();
  signOut.mockReset().mockResolvedValue(undefined);
  handoff.mockReset().mockResolvedValue(undefined);
});

it('shows a retryable logout failure instead of leaving a rejected button promise unhandled', async () => {
  const error = new Error('Saved session could not be removed');
  signOut.mockRejectedValueOnce(error);
  render(<ApplicationStatusScreen />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
  await waitFor(() => expect(showToast).toHaveBeenCalledWith('error', 'Could not sign out. Please try again.'));
  expect(captureException).toHaveBeenCalledWith(error, { context: 'applicant-sign-out' });
});

it('explains the deletion website handoff and closes its dialog without signing out', async () => {
  render(<ApplicationStatusScreen />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
  expect(screen.getByText(/Opening the website does not delete your account/).textContent).toContain('sign you out');
  fireEvent.click(screen.getByRole('button', { name: 'Continue on website' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue on website' })).toBeNull());
  expect(handoff).toHaveBeenCalledOnce();
  expect(signOut).not.toHaveBeenCalled();
});
