import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** playa-0i3qp.11.43: the picker shown after a 409 EVENT_REQUIRED from a scoped member route. */

const mocks = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  reset: vi.fn(),
  auth: { session: { user: { id: 'user-1' } } } as { session: { user: { id: string } } | null },
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ resetQueries: mocks.reset }) }));
vi.mock('@/lib/mmkv-storage', () => ({
  syncStorage: {
    getItem: (key: string) => mocks.stored.get(key) ?? null,
    setItem: (key: string, value: string) => mocks.stored.set(key, value),
    removeItem: (key: string) => mocks.stored.delete(key),
  },
}));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://camp.test' }));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: typeof mocks.auth) => unknown) => selector(mocks.auth),
}));
vi.mock('react-native-paper', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Dialog = ({ children, visible }: { children: ReactNode; visible: boolean }) =>
    visible ? <div role="dialog">{children}</div> : null;
  return {
    Portal: Box,
    Dialog: Object.assign(Dialog, { Title: Box, Content: Box, Actions: Box }),
    Text: Box,
    List: {
      Item: ({ title, description, onPress }: { title: string; description?: string; onPress: () => void }) => (
        <button type="button" onClick={onPress}>
          {title}
          {description ? ` (${description})` : ''}
        </button>
      ),
    },
    Button: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
  };
});

import { EventPickerDialog } from '@/components/member/event-picker-dialog';
import { eventScopeStorageKey, useEventScopeStore } from '@/stores/event-scope-store';

const KEY = eventScopeStorageKey('user-1', 'https://camp.test');

const candidates = [
  { id: 'event-1', name: 'Burn', startDate: '2026-08-30', endDate: '2026-09-07' },
  { id: 'event-2', name: 'Regional', startDate: null, endDate: null },
];

afterEach(cleanup);
beforeEach(() => {
  mocks.reset.mockReset();
  mocks.stored.clear();
  mocks.auth.session = { user: { id: 'user-1' } };
  useEventScopeStore.getState().reset();
});

it('stays hidden until a scoped route offers candidates', () => {
  render(<EventPickerDialog />);
  expect(screen.queryByRole('dialog')).toBeNull();

  act(() => useEventScopeStore.getState().offerCandidates('user-1', candidates));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText('Burn (2026-08-30 – 2026-09-07)')).toBeTruthy();
  expect(screen.getByText('Regional')).toBeTruthy();
});

it('selects the event for this account', () => {
  render(<EventPickerDialog />);
  act(() => {
    useEventScopeStore.getState().offerCandidates('user-1', candidates);
  });

  fireEvent.click(screen.getByText('Regional'));

  expect(useEventScopeStore.getState()).toMatchObject({
    selectedEventId: 'event-2',
    ownerUserId: 'user-1',
    candidates: [],
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  // Kept for the next launch, under this account and camp.
  expect(mocks.stored.get(KEY)).toBe('event-2');
});

it('closes on "Not now" without picking an event', () => {
  render(<EventPickerDialog />);
  act(() => {
    useEventScopeStore.getState().offerCandidates('user-1', candidates);
  });

  fireEvent.click(screen.getByText('Not now'));

  expect(useEventScopeStore.getState()).toMatchObject({ selectedEventId: null, candidates: [] });
});

it('drops a selection made by another account', () => {
  useEventScopeStore.getState().selectEvent('user-0', 'event-1');
  render(<EventPickerDialog />);

  expect(useEventScopeStore.getState()).toMatchObject({ selectedEventId: null, ownerUserId: 'user-1' });
});

it('restores a stored pick that the next 409 still offers, without the picker', () => {
  mocks.stored.set(KEY, 'event-2');
  render(<EventPickerDialog />);
  expect(useEventScopeStore.getState().selectedEventId).toBe('event-2');

  let kept = false;
  act(() => {
    kept = useEventScopeStore.getState().offerCandidates('user-1', candidates);
  });

  expect(kept).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(mocks.stored.get(KEY)).toBe('event-2');
});

it('drops a stored pick the 409 no longer offers and shows the picker', () => {
  mocks.stored.set(KEY, 'event-gone');
  render(<EventPickerDialog />);

  act(() => {
    useEventScopeStore.getState().offerCandidates('user-1', candidates);
  });

  expect(useEventScopeStore.getState().selectedEventId).toBeNull();
  expect(mocks.stored.has(KEY)).toBe(false);
  expect(screen.getByRole('dialog')).toBeTruthy();
});

it('checks a stored pick against candidates offered before it loaded', () => {
  mocks.stored.set(KEY, 'event-gone');
  useEventScopeStore.getState().offerCandidates('user-1', candidates);

  render(<EventPickerDialog />);

  expect(useEventScopeStore.getState().selectedEventId).toBeNull();
  expect(mocks.stored.has(KEY)).toBe(false);
  expect(screen.getByRole('dialog')).toBeTruthy();
});

it("never loads another account's stored pick", () => {
  mocks.stored.set(eventScopeStorageKey('user-0', 'https://camp.test'), 'event-1');
  render(<EventPickerDialog />);

  expect(useEventScopeStore.getState()).toMatchObject({ ownerUserId: 'user-1', selectedEventId: null });
});

it("drops another account's open candidates when this account loads", () => {
  useEventScopeStore.getState().hydrate('user-0', 'https://camp.test');
  useEventScopeStore.getState().offerCandidates('user-0', candidates);
  render(<EventPickerDialog />);

  expect(useEventScopeStore.getState()).toMatchObject({ ownerUserId: 'user-1', candidates: [] });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it("ignores candidates and stale-pick drops for another account's request", () => {
  mocks.stored.set(KEY, 'event-1');
  render(<EventPickerDialog />);

  let kept = true;
  act(() => {
    kept = useEventScopeStore.getState().offerCandidates('user-0', candidates);
    useEventScopeStore.getState().forgetSelection('user-0');
  });

  expect(kept).toBe(false);
  expect(useEventScopeStore.getState()).toMatchObject({ selectedEventId: 'event-1', candidates: [] });
  expect(mocks.stored.get(KEY)).toBe('event-1');
});

/** The predicate the picker passed to the last resetQueries call. */
function resetPredicate(): (query: { queryKey: readonly unknown[] }) => boolean {
  return mocks.reset.mock.calls.at(-1)?.[0].predicate;
}

it("resets this account's unscoped scoped reads when a stale pick is dropped", () => {
  mocks.stored.set(KEY, 'event-1');
  render(<EventPickerDialog />);
  expect(mocks.reset).not.toHaveBeenCalled();

  act(() => useEventScopeStore.getState().forgetSelection('user-1'));

  expect(mocks.reset).toHaveBeenCalledTimes(1);
  const predicate = resetPredicate();
  const host = 'https://camp.test';
  expect(predicate({ queryKey: ['shelter', 'user-1', null] })).toBe(true);
  expect(predicate({ queryKey: ['shifts', 'api-v1', 'user-1', host, null, 'available', 'd'] })).toBe(true);
  expect(predicate({ queryKey: ['directory-api-v1', 'user-1', host, null, '', 0, {}] })).toBe(true);
  expect(predicate({ queryKey: ['shelter', 'user-1', 'event-2'] })).toBe(false);
  expect(predicate({ queryKey: ['shelter', 'user-0', null] })).toBe(false);
  expect(predicate({ queryKey: ['shelter', 'user-1'] })).toBe(false);
  expect(predicate({ queryKey: ['dashboard', 'api-v1', 'user-1', host, 'd'] })).toBe(false);
});

it('drops the stale pick from a 409 that leaves it out the same way', () => {
  mocks.stored.set(KEY, 'event-gone');
  render(<EventPickerDialog />);

  act(() => {
    useEventScopeStore.getState().offerCandidates('user-1', candidates);
  });

  expect(mocks.reset).toHaveBeenCalledTimes(1);
});

it('leaves the cache alone for a pick, a launch, or another account', () => {
  mocks.stored.set(KEY, 'event-1');
  render(<EventPickerDialog />);
  act(() => useEventScopeStore.getState().selectEvent('user-1', 'event-2'));
  act(() => {
    mocks.auth.session = { user: { id: 'user-2' } };
  });
  render(<EventPickerDialog />);

  expect(mocks.reset).not.toHaveBeenCalled();
});
