import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const { supabaseMock, channelMock, getSubscribeCallback, getOnHandler } = vi.hoisted(() => {
  let subscribeCallback: ((status: string, err?: unknown) => void) | null = null;
  let onHandler: (() => void) | null = null;

  const channelMock = {
    on: vi.fn((event: string, _filter: unknown, handler: () => void) => {
      if (event === 'postgres_changes') {
        onHandler = handler;
      }
      return channelMock;
    }),
    subscribe: vi.fn((cb: (status: string, err?: unknown) => void) => {
      subscribeCallback = cb;
      return channelMock;
    }),
  } as any;

  const supabaseMock = {
    channel: vi.fn(() => channelMock),
    removeChannel: vi.fn(),
  } as any;

  return {
    supabaseMock,
    channelMock,
    getSubscribeCallback: () => subscribeCallback,
    getOnHandler: () => onHandler,
  };
});

const infoMock = vi.fn();
const warnMock = vi.fn();
const captureExceptionMock = vi.fn();

vi.mock('@/lib/supabase', () => ({ supabase: supabaseMock }));

vi.mock('@/lib/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: (...args: unknown[]) => infoMock(...args),
    warn: (...args: unknown[]) => warnMock(...args),
    error: vi.fn(),
    captureException: (...args: unknown[]) => captureExceptionMock(...args),
  },
}));

import { usePayDuesRealtime } from '@/hooks/use-pay-dues-realtime';

describe('usePayDuesRealtime', () => {
  beforeEach(() => {
    infoMock.mockClear();
    warnMock.mockClear();
    captureExceptionMock.mockClear();
  });

  it('subscribes to pay-dues-payments and invalidates query on INSERT', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    renderHook(() => usePayDuesRealtime('user-1', queryClient));

    expect(supabaseMock.channel).toHaveBeenCalledWith('pay-dues-payments');
    expect(channelMock.on).toHaveBeenCalled();
    expect(channelMock.subscribe).toHaveBeenCalled();

    const handler = getOnHandler();
    expect(handler).toBeTypeOf('function');

    // Simulate INSERT event handler
    handler!();

    expect(infoMock).toHaveBeenCalledWith(
      'Pay dues: payment row inserted, invalidating pay-dues-data',
    );
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['pay-dues-data'] });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
  });

  it('logs info on SUBSCRIBED status', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    renderHook(() => usePayDuesRealtime('user-1', queryClient));

    const cb = getSubscribeCallback();
    expect(cb).toBeTypeOf('function');

    cb!('SUBSCRIBED');

    expect(infoMock).toHaveBeenCalledWith('Pay dues Realtime subscribed', { userId: 'user-1' });
  });

  it('warns (not captureException) on TIMED_OUT and CLOSED', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    renderHook(() => usePayDuesRealtime('user-1', queryClient));

    const cb = getSubscribeCallback();
    expect(cb).toBeTypeOf('function');

    cb!('TIMED_OUT', new Error('timeout'));
    cb!('CLOSED');

    expect(warnMock).toHaveBeenCalledTimes(2);
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });

  it('captures exception on CHANNEL_ERROR with error object', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    renderHook(() => usePayDuesRealtime('user-1', queryClient));

    const cb = getSubscribeCallback();
    expect(cb).toBeTypeOf('function');

    const error = new Error('channel error');
    cb!('CHANNEL_ERROR', error);

    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    const [passedError, context] = captureExceptionMock.mock.calls[0] as [
      Error,
      { context: string; userId: string; status: string },
    ];
    expect(passedError).toBe(error);
    expect(context).toEqual({ context: 'pay-dues-realtime', userId: 'user-1', status: 'CHANNEL_ERROR' });
  });

  it('warns when CHANNEL_ERROR has no error object', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    renderHook(() => usePayDuesRealtime('user-1', queryClient));

    const cb = getSubscribeCallback();
    expect(cb).toBeTypeOf('function');

    cb!('CHANNEL_ERROR');

    expect(warnMock).toHaveBeenCalledWith('Pay dues Realtime channel error without error object', {
      context: 'pay-dues-realtime',
      userId: 'user-1',
      status: 'CHANNEL_ERROR',
    });
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });

  it('removes channel on unmount', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    const { unmount } = renderHook(() => usePayDuesRealtime('user-1', queryClient));
    unmount();

    expect(supabaseMock.removeChannel).toHaveBeenCalledWith(channelMock);
  });

  it('skips subscription when userId is null', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;
    supabaseMock.channel.mockClear();

    renderHook(() => usePayDuesRealtime(null, queryClient));

    expect(supabaseMock.channel).not.toHaveBeenCalled();
  });

  it('does nothing for unrecognised status values', () => {
    const queryClient = { invalidateQueries: vi.fn() } as any;

    renderHook(() => usePayDuesRealtime('user-1', queryClient));

    const cb = getSubscribeCallback();
    cb!('UNKNOWN_STATUS');

    expect(infoMock).not.toHaveBeenCalled();
    expect(warnMock).not.toHaveBeenCalled();
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });
});

