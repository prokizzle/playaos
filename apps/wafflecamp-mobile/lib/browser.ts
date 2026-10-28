import { openBrowserAsync } from 'expo-web-browser';
import { logger } from '@/lib/logger';

const URL_PATTERN = /^https?:\/\//;

/**
 * Safely open a URL in the in-app browser.
 * Validates the URL before opening — logs and returns if invalid.
 * Re-throws errors so callers can handle them (e.g. show toast).
 */
export async function openUrl(url: string | null | undefined): Promise<void> {
  if (!url || !URL_PATTERN.test(url)) {
    logger.warn('openUrl called with invalid URL', { url: url ?? 'null' });
    return;
  }
  await openBrowserAsync(url);
}
