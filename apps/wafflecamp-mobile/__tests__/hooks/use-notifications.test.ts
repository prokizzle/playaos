import { createElement, type PropsWithChildren } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import * as ExpoNotifications from 'expo-notifications';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient } from './test-utils';

const mocks = vi.hoisted(() => ({
  get: vi.fn(), put: vi.fn(), logger: { captureException: vi.fn(), warn: vi.fn() },
  auth: { session: { user: { id: 'account-1' } } as { user: { id: string } } | null },
}));
vi.mock('@/lib/api', () => ({ api: { get: mocks.get, put: mocks.put } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test' }));
vi.mock('@/lib/logger', () => ({ logger: mocks.logger }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (select: (state: typeof mocks.auth) => unknown) => select(mocks.auth) }));
import { notificationsQueryOptions, unreadCountQueryOptions, useNotifications, useUnreadCount, useMarkRead, useMarkAllRead } from '@/hooks/use-notifications';
import { queryKeys } from '@/lib/query-keys';
import { acknowledgeInbox, fetchInbox, type InboxPage } from '@/lib/services/inbox-requests';

const row = { id: 'n1', category: 'camp_announcements', title: 'Hello', body: 'Text', data: null, sentAt: '2026-10-10', createdAt: '2026-10-10', readAt: null };
const page: InboxPage = { notifications: [row], total: 1, unreadCount: 3, receiptContext: { profileId: 'verified-profile', backend: 'playaos', writeVersion: 1 } };
function setup(seed = true) {
  const client = createTestQueryClient();
  if (seed) client.setQueryData(queryKeys.inboxApi('account-1', 'https://api.test'), page);
  const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}
beforeEach(() => {
  vi.resetAllMocks(); mocks.auth.session = { user: { id: 'account-1' } };
  mocks.get.mockResolvedValue(page); mocks.put.mockResolvedValue({ success: true });
  vi.mocked(ExpoNotifications.setBadgeCountAsync).mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('inbox request contract', () => {
  it('reads the existing latest-100 window and normalizes safe fields', async () => {
    mocks.get.mockResolvedValue({ ...page, notifications: [{ ...row, sentAt: null, data: { link: '/member/shifts', sent_by: 'private' }, userIds: ['private'] }] });
    const result = await fetchInbox();
    expect(mocks.get).toHaveBeenCalledWith('/api/member/inbox?limit=100&offset=0');
    expect(result.notifications[0]).toEqual({ ...row, sentAt: row.createdAt, data: { link: '/member/shifts' } });
  });
  it('preserves timestamps, read state and zero counts', async () => {
    mocks.get.mockResolvedValue({ ...page, unreadCount: 0, notifications: [{ ...row, sentAt: 'sent', readAt: 'read', data: { link: 5 } }] });
    const result = await fetchInbox(); expect(result.unreadCount).toBe(0);
    expect(result.notifications[0]).toMatchObject({ sentAt: 'sent', readAt: 'read', data: null });
  });
  it('propagates read and acknowledgement failures without direct-storage fallback', async () => {
    mocks.get.mockRejectedValueOnce(new Error('read failed')); await expect(fetchInbox()).rejects.toThrow('read failed');
    mocks.put.mockRejectedValueOnce(new Error('write failed')); await expect(acknowledgeInbox(['n1'], page.receiptContext)).rejects.toThrow('write failed');
  });
  it('sends exact displayed IDs and verified target expectations', async () => {
    await acknowledgeInbox(['n1', 'n2'], page.receiptContext);
    expect(mocks.put).toHaveBeenCalledWith('/api/member/inbox', { notificationIds: ['n1', 'n2'], expectedProfileId: 'verified-profile', expectedBackend: 'playaos' });
  });
  it('does nothing for an empty batch', async () => {
    await acknowledgeInbox([], undefined); expect(mocks.put).not.toHaveBeenCalled();
  });
  it.each([undefined, { profileId: '', backend: 'legacy', writeVersion: 1 }, { profileId: 'p', backend: 'playaos', writeVersion: 0 }, { profileId: 'p', backend: 'unknown', writeVersion: 1 }])('refuses unbound context %o', async (context) => {
    await expect(acknowledgeInbox(['n1'], context as InboxPage['receiptContext'])).rejects.toThrow('Refresh your inbox'); expect(mocks.put).not.toHaveBeenCalled();
  });
});

describe('shared scoped inbox query', () => {
  it('shares the query for rows and count with a new account/host namespace', () => {
    expect(notificationsQueryOptions('a').queryKey).toEqual(unreadCountQueryOptions('a').queryKey);
    expect(notificationsQueryOptions('a').queryKey).toEqual(['inbox-api-v1', 'a', 'https://api.test']);
    expect(notificationsQueryOptions('a').queryKey).not.toEqual(notificationsQueryOptions('b').queryKey);
    expect(queryKeys.inboxApi('a', 'other')).not.toEqual(queryKeys.inboxApi('a', 'https://api.test'));
    expect(notificationsQueryOptions('').enabled).toBe(false); expect(unreadCountQueryOptions('').enabled).toBe(false);
  });
  it('selects both rows and whole-inbox count with one network request', async () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('web');
    const { wrapper } = setup(false);
    const { result } = renderHook(() => ({ rows: useNotifications(), count: useUnreadCount() }), { wrapper });
    await waitFor(() => expect(result.current.rows.isSuccess).toBe(true));
    expect(result.current.rows.data).toEqual([row]); expect(result.current.count.data).toBe(3); expect(mocks.get).toHaveBeenCalledOnce();
  });
  it('disables reads without a session', () => {
    mocks.auth.session = null; const { wrapper } = setup(false);
    const { result } = renderHook(() => ({ rows: useNotifications(), count: useUnreadCount() }), { wrapper });
    expect(result.current.rows.fetchStatus).toBe('idle'); expect(result.current.count.fetchStatus).toBe('idle'); expect(mocks.get).not.toHaveBeenCalled();
  });
  it('sets the actual native badge count', async () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios'); const { wrapper } = setup();
    renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(ExpoNotifications.setBadgeCountAsync).toHaveBeenCalledWith(3));
  });
  it('refetches on foreground and removes the listener on unmount', async () => {
    let callback: ((state: AppStateStatus) => void) | undefined;
    const remove = vi.fn(); vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => { callback = listener; return { remove }; });
    const { wrapper } = setup(); const hook = renderHook(() => useUnreadCount(), { wrapper });
    act(() => callback?.('background')); expect(mocks.get).not.toHaveBeenCalled();
    await act(async () => callback?.('active')); await waitFor(() => expect(mocks.get).toHaveBeenCalledOnce());
    hook.unmount(); expect(remove).toHaveBeenCalledOnce();
  });
});

describe('receipt hooks', () => {
  it('marks one message and invalidates only the bound API query', async () => {
    const { client, wrapper } = setup(); const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useMarkRead(), { wrapper });
    await act(async () => { await result.current.mutateAsync('n1'); });
    expect(mocks.put).toHaveBeenCalledWith('/api/member/inbox', expect.objectContaining({ notificationIds: ['n1'] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.inboxApi('account-1', 'https://api.test') });
  });
  it('bulk acknowledgement refreshes remaining unread arrivals instead of forcing zero', async () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios');
    mocks.get.mockResolvedValue({ ...page, unreadCount: 1 }); const { wrapper } = setup();
    const { result } = renderHook(() => ({ count: useUnreadCount(), mark: useMarkAllRead() }), { wrapper });
    await act(async () => { await result.current.mark.mutateAsync(['n1']); });
    await waitFor(() => expect(result.current.count.data).toBe(1));
    expect(ExpoNotifications.setBadgeCountAsync).toHaveBeenCalledWith(1);
    expect(ExpoNotifications.setBadgeCountAsync).not.toHaveBeenCalledWith(0);
  });
  it('refuses writes without an inbox context', async () => {
    const { wrapper } = setup(false); const { result } = renderHook(() => useMarkRead(), { wrapper });
    await act(async () => { await expect(result.current.mutateAsync('n1')).rejects.toThrow('Refresh your inbox'); });
    expect(mocks.put).not.toHaveBeenCalled(); expect(mocks.logger.captureException).toHaveBeenCalled();
  });
  it('reports individual and bulk API errors', async () => {
    const { wrapper } = setup(); mocks.put.mockRejectedValue(new Error('rejected'));
    const { result } = renderHook(() => ({ one: useMarkRead(), all: useMarkAllRead() }), { wrapper });
    await act(async () => { await expect(result.current.one.mutateAsync('n1')).rejects.toThrow('rejected'); await expect(result.current.all.mutateAsync(['n1'])).rejects.toThrow('rejected'); });
    expect(mocks.logger.captureException).toHaveBeenCalledWith(expect.any(Error), { context: 'mark-notification-read' });
    expect(mocks.logger.captureException).toHaveBeenCalledWith(expect.any(Error), { context: 'mark-all-notifications-read' });
  });
  it('handles empty bulk requests and absent sessions without API writes', async () => {
    const { wrapper } = setup(); mocks.auth.session = null;
    const { result } = renderHook(() => ({ one: useMarkRead(), all: useMarkAllRead() }), { wrapper });
    await act(async () => { await expect(result.current.one.mutateAsync('n1')).rejects.toThrow('Not authenticated'); await result.current.all.mutateAsync(['n1']); await result.current.all.mutateAsync([]); });
    expect(mocks.put).not.toHaveBeenCalled();
  });
});


describe('inbox cache migration isolation', () => {
  it('does not hydrate legacy rows or unread counts into the API inbox', () => {
    const client = createTestQueryClient();
    client.setQueryData(queryKeys.notifications('account-1'), [row]);
    client.setQueryData(queryKeys.unreadCount('account-1'), 0);
    expect(client.getQueryData(queryKeys.inboxApi('account-1', 'https://api.test'))).toBeUndefined();
    expect(queryKeys.notificationsAll()).not.toEqual(queryKeys.inboxApiAll());
    expect(queryKeys.unreadCountAll()).not.toEqual(queryKeys.inboxApiAll());
    client.clear();
  });
});
