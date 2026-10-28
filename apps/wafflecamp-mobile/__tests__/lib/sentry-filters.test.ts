import { afterEach, describe, expect, it } from 'vitest';
import {
  clearOtaReloadInProgress,
  isExpectedSentryContext,
  isExpectedSentryError,
  markOtaReloadInProgress,
} from '@/lib/sentry-filters';

describe('isExpectedSentryError', () => {
  it('filters expo-calendar deprecation errors', () => {
    expect(
      isExpectedSentryError(
        'Method isAvailableAsync imported from "expo-calendar" is deprecated.',
      ),
    ).toBe(true);
  });

  it('filters Supabase auth rate-limit errors', () => {
    expect(
      isExpectedSentryError(
        'For security purposes, you can only request this after 53 seconds.',
      ),
    ).toBe(true);
  });

  it('filters missing authorization header errors', () => {
    expect(isExpectedSentryError('Missing or invalid authorization header')).toBe(true);
  });

  it('filters iOS push notification permission errors', () => {
    expect(
      isExpectedSentryError('Notifications are not allowed for this application'),
    ).toBe(true);
  });

  it('filters SecureStore keychain access errors', () => {
    expect(
      isExpectedSentryError("Calling the 'getValueWithKeyAsync' function has failed"),
    ).toBe(true);
  });

  it('filters expected session expiry messages', () => {
    expect(isExpectedSentryError('Your session has expired. Please sign in again.')).toBe(
      true,
    );
  });

  it('filters spurious Supabase Realtime transport noise', () => {
    expect(isExpectedSentryError('channel error: transport failure')).toBe(true);
    expect(isExpectedSentryError('socket closed: 1000')).toBe(true);
    expect(isExpectedSentryError('socket closed: 1001 (Stream end encountered)')).toBe(true);
    expect(isExpectedSentryError('InvalidJWTToken: Token has expired 6008 seconds ago')).toBe(true);
  });

  it('does not filter actionable WebSocket close codes (only benign 1000/1001)', () => {
    expect(isExpectedSentryError('socket closed: 1006 (Abnormal closure)')).toBe(false);
    expect(isExpectedSentryError('socket closed: 1011 (Server error)')).toBe(false);
  });

  it('does not filter unexpected errors', () => {
    expect(isExpectedSentryError('Cannot read property of undefined')).toBe(false);
  });

  it('does not filter post-refresh authorization failures', () => {
    expect(
      isExpectedSentryError(
        'Authorization failed after refreshing your session. Please sign in again.',
      ),
    ).toBe(false);
  });
});

describe('isExpectedSentryContext', () => {
  it('filters expected calendar module load failures', () => {
    expect(isExpectedSentryContext('calendar-load-module')).toBe(true);
  });

  it('does not filter unrelated contexts', () => {
    expect(isExpectedSentryContext('shift-calendar-sync')).toBe(false);
  });
});

describe('OTA reload AbortError window', () => {
  afterEach(() => {
    clearOtaReloadInProgress();
  });

  it('does not filter AbortErrors outside the reload window', () => {
    expect(isExpectedSentryError('AbortError: The user aborted a request.')).toBe(false);
  });

  it('filters AbortErrors once the reload window opens', () => {
    markOtaReloadInProgress();
    expect(isExpectedSentryError('AbortError: The user aborted a request.')).toBe(true);
  });

  it('surfaces AbortErrors again after the window is cleared', () => {
    markOtaReloadInProgress();
    clearOtaReloadInProgress();
    expect(isExpectedSentryError('AbortError: The user aborted a request.')).toBe(false);
  });
});
