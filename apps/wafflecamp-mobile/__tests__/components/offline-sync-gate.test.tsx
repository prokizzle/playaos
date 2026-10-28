import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  userId: 'user-1' as string | undefined,
  online: true,
  count: 1,
}));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => state.userId }));
vi.mock('@/hooks/use-offline-sync', () => ({
  useOfflineSync: () => ({ isOnline: state.online, queuedCount: state.count }),
}));
vi.mock('@/components/offline-banner', () => ({
  OfflineBanner: ({ onReview, isOnline }: { onReview?: () => void; isOnline: boolean }) => (
    <button onClick={onReview}>{isOnline ? 'Pending online' : 'Offline'}</button>
  ),
}));
vi.mock('@/components/pending-changes-dialog', () => ({
  PendingChangesDialog: ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>Close review</button>
  ),
}));
import { OfflineSyncGate } from '@/components/offline-sync-gate';
afterEach(() => {
  cleanup();
  state.userId = 'user-1';
  state.online = true;
  state.count = 1;
});
function Gate({ children }: { children?: ReactNode }) {
  return <OfflineSyncGate>{children ?? 'App content'}</OfflineSyncGate>;
}
it('exposes online pending work and can open and close recovery', () => {
  render(<Gate />);
  fireEvent.click(screen.getByText('Pending online'));
  fireEvent.click(screen.getByText('Close review'));
  expect(screen.queryByText('Close review')).toBeNull();
  expect(screen.getByText('App content')).toBeTruthy();
});
it('does not expose pending work without a signed-in account', () => {
  state.userId = undefined;
  render(<Gate />);
  expect(screen.queryByText('Pending online')).toBeNull();
});
it('shows connectivity without queued work', () => {
  state.online = false;
  state.count = 0;
  render(<Gate />);
  expect(screen.getByText('Offline')).toBeTruthy();
});
it('hides the banner when online with no pending work', () => {
  state.count = 0;
  render(<Gate />);
  expect(screen.queryByText('Pending online')).toBeNull();
});

it('closes recovery when the authenticated account changes', () => {
  const view = render(<Gate />);
  fireEvent.click(screen.getByText('Pending online'));
  expect(screen.getByText('Close review')).toBeTruthy();
  state.userId = 'another-account';
  view.rerender(<Gate />);
  expect(screen.queryByText('Close review')).toBeNull();
});
