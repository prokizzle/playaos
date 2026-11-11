import { act, fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  discard: vi.fn(),
  export: vi.fn(),
  flush: vi.fn(),
  share: vi.fn(),
  alert: vi.fn(),
  invalidate: vi.fn(),
  subscribe: vi.fn(),
}));
vi.mock('@/lib/offline/mutation-queue', () => ({
  getQueuedOfflineMutations: mocks.get,
  discardOfflineMutation: mocks.discard,
  exportOfflineMutations: mocks.export,
  flushOfflineMutations: mocks.flush,
  subscribeOfflineMutationQueue: mocks.subscribe,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock('react-native', () => ({
  Alert: { alert: mocks.alert },
  Share: { share: mocks.share },
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('react-native-paper', () => {
  const Box = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  return {
    Portal: Box,
    Dialog: Object.assign(Box, { Title: Box, Content: Box, Actions: Box }),
    Text: Box,
    Button: ({
      children,
      onPress,
      disabled,
    }: {
      children: ReactNode;
      onPress: () => void;
      disabled: boolean;
    }) => (
      <button disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
  };
});
import { PendingChangesDialog } from '@/components/pending-changes-dialog';
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  mocks.get.mockReturnValue([{ id: 'old', kind: 'profile-update', createdAt: '2020-01-01' }]);
  mocks.subscribe.mockReturnValue(vi.fn());
  mocks.export.mockReturnValue('original edits');
  mocks.flush.mockResolvedValue(0);
});
it('requires confirmation before removing one edit', async () => {
  render(<PendingChangesDialog isOnline onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('Remove'));
  expect(mocks.discard).not.toHaveBeenCalled();
  const choices = mocks.alert.mock.calls[0][2];
  expect(choices[0]).toMatchObject({ text: 'Cancel', style: 'cancel' });
  await act(async () => choices[1].onPress());
  expect(mocks.discard).toHaveBeenCalledWith('old');
});
it('exports only on request and preserves pending work', async () => {
  render(<PendingChangesDialog isOnline onClose={vi.fn()} />);
  expect(mocks.share).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Export'));
  await waitFor(() =>
    expect(mocks.share).toHaveBeenCalledWith({
      title: 'Pending camp changes',
      message: 'original edits',
    }),
  );
  expect(mocks.discard).not.toHaveBeenCalled();
});
it('keeps a blocked retry visible without invalidating saved data', async () => {
  render(<PendingChangesDialog isOnline onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('Retry'));
  await screen.findByText('Some changes are still pending. Keep a copy before re-entering them.');
  expect(mocks.invalidate).not.toHaveBeenCalled();
});
it('refreshes data after successful retry and renders an empty queue', async () => {
  mocks.flush.mockImplementation(async () => {
    mocks.get.mockReturnValue([]);
    mocks.subscribe.mock.calls[0][0]();
    return 1;
  });
  render(<PendingChangesDialog isOnline onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('Retry'));
  await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledOnce());
  expect(screen.getAllByText('No pending changes.').length).toBeGreaterThan(0);
});
it('reports export failure and leaves edits available', async () => {
  mocks.share.mockRejectedValue(new Error('cancelled'));
  render(<PendingChangesDialog isOnline={false} onClose={vi.fn()} />);
  expect((screen.getByText('Retry') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('Export'));
  await screen.findByText('Could not complete that action. Review the pending list and try again.');
  expect(mocks.discard).not.toHaveBeenCalled();
});

it('shows the held item, what to do, and that later edits wait behind it (playa-0i3qp.11.4.7)', () => {
  mocks.get.mockReturnValue([
    {
      id: 'held',
      kind: 'packing-api-v1',
      createdAt: '2026-08-01',
      notice: 'Pick the event, make the change again, then remove this entry.',
      payload: { itemId: 'base/tent', itemName: 'Tent', status: 'packed' },
    },
    {
      id: 'behind',
      kind: 'profile-api-v1',
      createdAt: '2026-08-02',
      payload: { patch: { arrivalDate: '2026-08-25' } },
    },
  ]);
  render(<PendingChangesDialog isOnline onClose={vi.fn()} />);
  expect(screen.getByText('Tent: packed')).toBeTruthy();
  expect(screen.getByText('Pick the event, make the change again, then remove this entry.')).toBeTruthy();
  expect(screen.getByText(/Changes saved after this one wait until it is removed/)).toBeTruthy();
  expect(screen.getByText('Changes arrival date')).toBeTruthy();
});

it('shows no held-behind line when nothing is held', () => {
  render(<PendingChangesDialog isOnline onClose={vi.fn()} />);
  expect(screen.queryByText(/wait until it is removed/)).toBeNull();
});

