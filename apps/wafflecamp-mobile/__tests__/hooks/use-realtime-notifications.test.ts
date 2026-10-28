import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

/* ------------------------------------------------------------------ */
/*  Hoisted mocks                                                      */
/* ------------------------------------------------------------------ */

const invalidateInboxMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/query-client', () => ({ queryClient: { invalidateQueries: invalidateInboxMock } }));

const { supabaseMock, channelMock, showToastMock, loggerMock, authState } = vi.hoisted(() => {
  const showToastMock = vi.fn();
  const loggerMock = {
    info: vi.fn(),
    warn: vi.fn(),
    captureException: vi.fn(),
    error: vi.fn(),
  };

  let subscribeCb: ((status: string, err?: Error) => void) | null = null;
  let broadcastCb: ((payload: any) => void) | null = null;

  const channelMock = {
    on: vi.fn().mockImplementation((_event: string, _filter: any, cb: any) => {
      broadcastCb = cb;
      return channelMock;
    }),
    subscribe: vi.fn().mockImplementation((cb: any) => {
      subscribeCb = cb;
      // Simulate immediate subscription success
      if (cb) cb('SUBSCRIBED');
      return channelMock;
    }),
    __getSubscribeCb: () => subscribeCb,
    __getBroadcastCb: () => broadcastCb,
  };

  const supabaseMock = {
    channel: vi.fn().mockReturnValue(channelMock),
    removeChannel: vi.fn(),
  };

  const authState = {
    session: { user: { id: 'u1' } } as any,
    role: 'member' as string | null,
    isLoading: false,
  };

  return { supabaseMock, channelMock, showToastMock, loggerMock, authState };
});

vi.mock('@/lib/supabase', () => ({ supabase: supabaseMock }));
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: vi.fn(() => authState),
}));

vi.mock('@/stores/toast-store', () => ({
  useToastStore: {
    getState: () => ({ showToast: showToastMock }),
  },
}));

import { useRealtimeNotifications } from '@/hooks/use-realtime-notifications';

beforeEach(() => {
  vi.clearAllMocks();
  authState.session = { user: { id: 'u1' } } as any;
  authState.role = 'member';
  authState.isLoading = false;
});

/* ================================================================== */

describe('useRealtimeNotifications', () => {
  it('subscribes to member channel on mount', () => {
    renderHook(() => useRealtimeNotifications());

    expect(supabaseMock.channel).toHaveBeenCalledWith('notifications:member');
    expect(channelMock.on).toHaveBeenCalledWith('broadcast', { event: 'notification' }, expect.any(Function));
    expect(channelMock.subscribe).toHaveBeenCalled();
  });

  it('subscribes to admin channel for admin role', () => {
    authState.role = 'admin';
    renderHook(() => useRealtimeNotifications());

    expect(supabaseMock.channel).toHaveBeenCalledWith('notifications:admin');
  });

  it('does not subscribe when isLoading', () => {
    authState.isLoading = true;
    renderHook(() => useRealtimeNotifications());

    expect(supabaseMock.channel).not.toHaveBeenCalled();
  });

  it('does not subscribe when no session', () => {
    authState.session = null;
    renderHook(() => useRealtimeNotifications());

    expect(supabaseMock.channel).not.toHaveBeenCalled();
  });

  it('does not subscribe for applicant role', () => {
    authState.role = 'applicant';
    renderHook(() => useRealtimeNotifications());

    expect(supabaseMock.channel).not.toHaveBeenCalled();
  });

  it('does not subscribe for unknown role', () => {
    authState.role = 'unknown';
    renderHook(() => useRealtimeNotifications());

    expect(supabaseMock.channel).not.toHaveBeenCalled();
  });

  it('shows toast when broadcast message with body is received', () => {
    renderHook(() => useRealtimeNotifications());

    const broadcastCb = channelMock.__getBroadcastCb();
    broadcastCb!({ payload: { body: 'New shift available!' } });

    expect(showToastMock).toHaveBeenCalledWith('info', 'New shift available!');
    expect(invalidateInboxMock).toHaveBeenCalledWith({ queryKey: ['inbox-api-v1'] });
    expect(loggerMock.info).toHaveBeenCalledWith('Realtime notification received', expect.any(Object));
  });

  it('shows toast with title when body is missing', () => {
    renderHook(() => useRealtimeNotifications());

    const broadcastCb = channelMock.__getBroadcastCb();
    broadcastCb!({ payload: { title: 'Hey there!' } });

    expect(showToastMock).toHaveBeenCalledWith('info', 'Hey there!');
  });

  it('does not show toast when both body and title are missing', () => {
    renderHook(() => useRealtimeNotifications());

    const broadcastCb = channelMock.__getBroadcastCb();
    broadcastCb!({ payload: {} });

    expect(showToastMock).not.toHaveBeenCalled();
    expect(loggerMock.info).toHaveBeenCalled(); // still logs
  });

  it('handles null payload gracefully', () => {
    renderHook(() => useRealtimeNotifications());

    const broadcastCb = channelMock.__getBroadcastCb();
    broadcastCb!({ payload: null });

    expect(showToastMock).not.toHaveBeenCalled();
    expect(loggerMock.info).toHaveBeenCalled();
  });

  it('logs SUBSCRIBED status', () => {
    renderHook(() => useRealtimeNotifications());

    // subscribe callback is called with 'SUBSCRIBED' by default in mock
    expect(loggerMock.info).toHaveBeenCalledWith('Realtime channel subscribed', expect.objectContaining({
      channelName: 'notifications:member',
    }));
  });

  it('captures exception on CHANNEL_ERROR with error object', () => {
    channelMock.subscribe.mockImplementation((cb: any) => {
      if (cb) cb('CHANNEL_ERROR', new Error('Connection lost'));
      return channelMock;
    });

    renderHook(() => useRealtimeNotifications());

    expect(loggerMock.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ context: 'realtime-notifications', status: 'CHANNEL_ERROR' }),
    );
  });

  it('logs warning on CHANNEL_ERROR without error object', () => {
    channelMock.subscribe.mockImplementation((cb: any) => {
      if (cb) cb('CHANNEL_ERROR');
      return channelMock;
    });

    renderHook(() => useRealtimeNotifications());

    expect(loggerMock.warn).toHaveBeenCalledWith('Realtime channel error without error object', expect.objectContaining({
      context: 'realtime-notifications',
      status: 'CHANNEL_ERROR',
    }));
  });

  it('logs warning on TIMED_OUT', () => {
    channelMock.subscribe.mockImplementation((cb: any) => {
      if (cb) cb('TIMED_OUT', new Error('timeout'));
      return channelMock;
    });

    renderHook(() => useRealtimeNotifications());

    expect(loggerMock.warn).toHaveBeenCalledWith('Realtime channel disconnected', expect.objectContaining({
      status: 'TIMED_OUT',
    }));
  });

  it('logs warning on CLOSED', () => {
    channelMock.subscribe.mockImplementation((cb: any) => {
      if (cb) cb('CLOSED');
      return channelMock;
    });

    renderHook(() => useRealtimeNotifications());

    expect(loggerMock.warn).toHaveBeenCalledWith('Realtime channel disconnected', expect.objectContaining({
      status: 'CLOSED',
    }));
  });

  it('removes channel on unmount', () => {
    // Restore default subscribe
    channelMock.subscribe.mockImplementation((cb: any) => {
      if (cb) cb('SUBSCRIBED');
      return channelMock;
    });

    const { unmount } = renderHook(() => useRealtimeNotifications());
    unmount();

    expect(supabaseMock.removeChannel).toHaveBeenCalledWith(channelMock);
  });

  it('does not warn when intentional cleanup emits CLOSED', () => {
    supabaseMock.removeChannel.mockImplementationOnce(() => {
      channelMock.__getSubscribeCb()?.('CLOSED');
    });

    const { unmount } = renderHook(() => useRealtimeNotifications());
    unmount();

    expect(loggerMock.warn).not.toHaveBeenCalledWith(
      'Realtime channel disconnected',
      expect.objectContaining({ status: 'CLOSED' }),
    );
  });
});
