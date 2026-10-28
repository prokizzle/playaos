import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    fetch: vi.fn(),
  },
}));

import NetInfo from '@react-native-community/netinfo';
import { getIsOnline, isOnlineFromNetInfo } from '@/lib/offline/network';

describe('isOnlineFromNetInfo', () => {
  it('returns false when disconnected', () => {
    expect(isOnlineFromNetInfo({ isConnected: false, isInternetReachable: true })).toBe(false);
  });

  it('returns false when internet is explicitly unreachable', () => {
    expect(isOnlineFromNetInfo({ isConnected: true, isInternetReachable: false })).toBe(false);
  });

  it('returns true when connected and internet reachability is unknown', () => {
    expect(isOnlineFromNetInfo({ isConnected: true, isInternetReachable: null })).toBe(true);
  });

  it('treats unknown connection state as online unless explicitly unreachable', () => {
    expect(isOnlineFromNetInfo({ isConnected: null, isInternetReachable: null })).toBe(true);
  });
});

describe('getIsOnline', () => {
  it('maps NetInfo.fetch through isOnlineFromNetInfo', async () => {
    vi.mocked(NetInfo.fetch).mockResolvedValueOnce({
      isConnected: true,
      isInternetReachable: true,
    } as never);

    await expect(getIsOnline()).resolves.toBe(true);
  });
});
