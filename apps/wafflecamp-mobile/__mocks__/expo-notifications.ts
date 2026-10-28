import { vi } from 'vitest';

export const AndroidImportance = { MAX: 5 };

export const setNotificationHandler = vi.fn();
export const getPermissionsAsync = vi.fn().mockResolvedValue({ status: 'granted' });
export const requestPermissionsAsync = vi.fn().mockResolvedValue({ status: 'granted' });
export const getExpoPushTokenAsync = vi.fn().mockResolvedValue({ data: 'ExponentPushToken[mock]' });
export const setNotificationChannelAsync = vi.fn();
export const setBadgeCountAsync = vi.fn().mockResolvedValue(undefined);
export const dismissAllNotificationsAsync = vi.fn().mockResolvedValue(undefined);
export const addNotificationReceivedListener = vi.fn();
export const addNotificationResponseReceivedListener = vi.fn();
