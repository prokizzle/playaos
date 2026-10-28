import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import { logger } from '@/lib/logger';

const LOCAL_NEXT_API_BASE_URL = 'http://localhost:3000';

function remapAndroidLocalhost(url: string): string {
  return Platform.OS === 'android'
    ? url.replace('://localhost', '://10.0.2.2').replace('://127.0.0.1', '://10.0.2.2')
    : url;
}

function isLocalSupabaseFunctionsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const isLocalHost =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '10.0.2.2';
    return isLocalHost && parsed.pathname.replace(/\/$/, '') === '/functions/v1';
  } catch {
    return false;
  }
}

export function resolveApiBaseUrl(rawApiBaseUrl: string | undefined): string {
  const trimmed = rawApiBaseUrl?.trim();

  if (!trimmed) {
    if (__DEV__) {
      logger.warn('EXPO_PUBLIC_API_BASE_URL is not configured; using local Next API server', {
        context: 'api-base-url-fallback',
      });
      return remapAndroidLocalhost(LOCAL_NEXT_API_BASE_URL);
    }

    logger.error('EXPO_PUBLIC_API_BASE_URL is required in non-development builds', {
      context: 'api-base-url-missing',
    });
    throw new Error('EXPO_PUBLIC_API_BASE_URL is required in non-development builds');
  }

  if (isLocalSupabaseFunctionsUrl(trimmed)) {
    if (__DEV__) {
      logger.warn('Ignoring local Supabase Functions API base for Next API routes', {
        context: 'api-base-url-fallback',
        configuredApiBaseUrl: trimmed,
        resolvedApiBaseUrl: LOCAL_NEXT_API_BASE_URL,
      });
    }
    return remapAndroidLocalhost(LOCAL_NEXT_API_BASE_URL);
  }

  return remapAndroidLocalhost(trimmed);
}
