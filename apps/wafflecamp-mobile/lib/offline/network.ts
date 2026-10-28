import NetInfo from '@react-native-community/netinfo';

export function isOnlineFromNetInfo(state: {
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
}): boolean {
  if (state.isConnected === false) {
    return false;
  }
  if (state.isInternetReachable === false) {
    return false;
  }
  return true;
}

export async function getIsOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return isOnlineFromNetInfo(state);
}
