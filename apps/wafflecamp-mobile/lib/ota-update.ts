import { logger } from '@/lib/logger';

/** Subset of expo-updates used by OTA flows — inject in tests instead of mocking the module. */
export type OtaUpdatesApi = {
  checkForUpdateAsync: () => Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync: () => Promise<{ isNew: boolean }>;
  reloadAsync: () => Promise<void>;
};

/**
 * Returns true when an update was fetched and is new (ready to apply).
 * Logs and returns false on failure.
 */
export async function runOtaUpdateCheck(updates: OtaUpdatesApi): Promise<boolean> {
  try {
    const { isAvailable } = await updates.checkForUpdateAsync();
    if (!isAvailable) return false;

    const { isNew } = await updates.fetchUpdateAsync();
    return Boolean(isNew);
  } catch (err) {
    logger.warn('OTA update check failed', { error: err });
    return false;
  }
}
