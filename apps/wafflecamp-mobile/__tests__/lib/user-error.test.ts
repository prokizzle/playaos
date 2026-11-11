import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockWarn = vi.fn();
const mockCaptureException = vi.fn();

vi.mock('@/lib/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: (...args: unknown[]) => mockWarn(...args),
    error: vi.fn(),
    captureException: (...args: unknown[]) => mockCaptureException(...args),
  },
}));

import { getUserErrorMessage } from '@/lib/user-error';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getUserErrorMessage', () => {
  it('returns friendly message and does not capture non-fatal email-too-long errors', () => {
    const error = new Error('AuthApiError: An email address is too long');

    const message = getUserErrorMessage(error, 'password-sign-in', 'fallback');

    expect(message).toBe('Your email address is too long. Please use a shorter email.');
    expect(mockWarn).toHaveBeenCalledWith('Handled user error', {
      context: 'password-sign-in',
      raw: 'AuthApiError: An email address is too long',
    });
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('treats authorization-attempt-unknown-reason errors as non-fatal and returns fallback', () => {
    const error = new Error('The authorization attempt failed for an unknown reason');

    const message = getUserErrorMessage(
      error,
      'apple-sign-in',
      'Apple sign-in failed. Please try again.',
    );

    expect(message).toBe('Apple sign-in failed. Please try again.');
    expect(mockWarn).toHaveBeenCalledWith('Handled user error', {
      context: 'apple-sign-in',
      raw: 'The authorization attempt failed for an unknown reason',
    });
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('captures unexpected errors and returns fallback message', () => {
    const error = new Error('Something went wrong');

    const message = getUserErrorMessage(error, 'some-context', 'fallback message');

    expect(message).toBe('fallback message');
    expect(mockCaptureException).toHaveBeenCalledWith(error, { context: 'some-context' });
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('returns friendly message for active bike reservation error and treats as non-fatal', () => {
    const error = new Error('You already have an active bike reservation');

    const message = getUserErrorMessage(error, 'bike-request', 'Bike request failed.');

    expect(message).toBe('You already have an active bike reservation.');
    expect(mockWarn).toHaveBeenCalledWith('Handled user error', {
      context: 'bike-request',
      raw: 'You already have an active bike reservation',
    });
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('returns connection message and does not capture AuthRetryableFetchError', () => {
    const error = Object.assign(new Error('Network request failed'), {
      name: 'AuthRetryableFetchError',
    });

    const message = getUserErrorMessage(error, 'email-otp-send', 'fallback');

    expect(message).toBe('No internet connection. Please check your network and try again.');
    expect(mockWarn).toHaveBeenCalledWith('Handled user error', {
      context: 'email-otp-send',
      raw: 'Network request failed',
    });
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('captures non-Error values and returns fallback message', () => {
    const message = getUserErrorMessage('raw string error', 'some-context', 'fallback');

    expect(message).toBe('fallback');
    expect(mockCaptureException).toHaveBeenCalledWith('raw string error', { context: 'some-context' });
  });

  it('shows the pick-an-event refusal verbatim and treats it as non-fatal (playa-0i3qp.11.4.19)', () => {
    // Same text as PICK_EVENT_TO_SAVE_MESSAGE in lib/services/profile-requests.ts.
    const message =
      'Pick an event to save travel and attendance details. Your other profile details can be saved now.';
    expect(getUserErrorMessage(new Error(message), 'profile-save', 'Failed to save.')).toBe(message);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });
});
