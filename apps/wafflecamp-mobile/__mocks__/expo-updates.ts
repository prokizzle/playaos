import { vi } from 'vitest';

/** Vitest stub — avoids loading native ExpoUpdates in jsdom. */
export const checkForUpdateAsync = vi.fn().mockResolvedValue({ isAvailable: false });
export const fetchUpdateAsync = vi.fn().mockResolvedValue({ isNew: false });
export const reloadAsync = vi.fn().mockResolvedValue(undefined);
