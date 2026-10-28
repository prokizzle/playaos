import { describe, it, expect, vi, beforeEach } from 'vitest';

const captureExceptionMock = vi.fn();
const addBreadcrumbMock = vi.fn();

vi.mock('@/lib/sentry', () => ({
  Sentry: {
    captureException: (...args: unknown[]) => captureExceptionMock(...args),
    addBreadcrumb: (...args: unknown[]) => addBreadcrumbMock(...args),
  },
}));

import { logger } from '@/lib/logger';

describe('logger log levels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('debug logs to console in __DEV__ mode but does not add breadcrumb', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logger.debug('debug message', { key: 'value' });
    expect(logSpy).toHaveBeenCalledWith('[DEBUG]', 'debug message', { key: 'value' });
    expect(addBreadcrumbMock).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });

  it('info logs to console in __DEV__ mode but does not add breadcrumb', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logger.info('info message');
    expect(logSpy).toHaveBeenCalledWith('[INFO]', 'info message', '');
    expect(addBreadcrumbMock).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });

  it('warn logs to console and adds breadcrumb', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    logger.warn('warn message', { detail: 'x' });
    expect(warnSpy).toHaveBeenCalledWith('[WARN]', 'warn message', { detail: 'x' });
    expect(addBreadcrumbMock).toHaveBeenCalledWith({
      category: 'app',
      message: 'warn message',
      level: 'warning',
      data: { detail: 'x' },
    });
    warnSpy.mockRestore();
  });

  it('error logs to console and adds breadcrumb with error level', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logger.error('error message', { detail: 'y' });
    expect(errorSpy).toHaveBeenCalledWith('[ERROR]', 'error message', { detail: 'y' });
    expect(addBreadcrumbMock).toHaveBeenCalledWith({
      category: 'app',
      message: 'error message',
      level: 'error',
      data: { detail: 'y' },
    });
    errorSpy.mockRestore();
  });
});

describe('logger.captureException', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes Error instances through unchanged and attaches context', () => {
    const error = new Error('boom');

    logger.captureException(error, { context: 'test', foo: 'bar' });

    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBe(error);
    expect(options.extra).toEqual({ context: 'test', foo: 'bar' });
  });

  it('normalizes plain objects with message into Error and preserves original object in extra', () => {
    const supabaseLikeError = {
      message: 'duplicate key value violates unique constraint',
      code: '23505',
      details: 'Key (email)=(test@example.com) already exists.',
      hint: 'Use a different email.',
    };

    logger.captureException(supabaseLikeError, { context: 'supabase-test' });

    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe(supabaseLikeError.message);
    expect(options.extra).toMatchObject({
      context: 'supabase-test',
      originalError: supabaseLikeError,
    });
  });

  it('wraps non-object values in Error and stores original value in extra', () => {
    logger.captureException('string failure', { context: 'string-test' });

    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('string failure');
    expect(options.extra).toMatchObject({
      context: 'string-test',
      originalError: 'string failure',
    });
  });

  it('handles null error with contextual unknown message and stores originalError', () => {
    logger.captureException(null, { context: 'null-test' });

    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown error in null-test');
    // null !== undefined, so originalError is set
    expect(options.extra).toHaveProperty('originalError', null);
  });

  it('handles undefined error with contextual unknown message and no originalError', () => {
    logger.captureException(undefined, { context: 'undefined-test' });

    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown error in undefined-test');
    expect(options.extra).not.toHaveProperty('originalError');
  });

  it('handles empty message object errors with contextual fallback message', () => {
    logger.captureException({ message: '', code: 'PGRST' }, { context: 'empty-message-test' });

    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown PGRST error in empty-message-test');
    expect(options.extra).toMatchObject({
      context: 'empty-message-test',
      originalError: { message: '', code: 'PGRST' },
    });
  });

  it('handles object errors without message using contextual fallback message', () => {
    logger.captureException({ code: 'PGRST' }, { context: 'no-message-test' });

    const [capturedError, options] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];

    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown PGRST error in no-message-test');
    expect(options.extra).toMatchObject({
      context: 'no-message-test',
      originalError: { code: 'PGRST' },
    });
  });

  it('trims whitespace-only object labels before fallback type selection', () => {
    logger.captureException({ name: '   ', code: '  PGRST  ' }, { context: 'trimmed-label-test' });

    const [capturedError] = captureExceptionMock.mock.calls[0] as [Error];
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown PGRST error in trimmed-label-test');
  });

  it('trims whitespace around context label in fallback messages', () => {
    logger.captureException(null, { context: '  spaced-context  ' });

    const [capturedError] = captureExceptionMock.mock.calls[0] as [
      Error,
      { extra?: Record<string, unknown> },
    ];
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown error in spaced-context');
  });

  it('uses "unknown-context" label when no context arg is provided', () => {
    logger.captureException(null);

    const [capturedError] = captureExceptionMock.mock.calls[0] as [Error];
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown error in unknown-context');
  });

  it('uses "unknown-context" label when context string is whitespace-only', () => {
    logger.captureException(null, { context: '   ' });

    const [capturedError] = captureExceptionMock.mock.calls[0] as [Error];
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown error in unknown-context');
  });

  it('uses name as type label when error object has name but no code', () => {
    logger.captureException({ name: 'NetworkError' }, { context: 'name-only-test' });

    const [capturedError] = captureExceptionMock.mock.calls[0] as [Error];
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown NetworkError error in name-only-test');
  });

  it('falls back to "object" type label when error object has neither name nor code', () => {
    logger.captureException({}, { context: 'empty-obj-test' });

    const [capturedError] = captureExceptionMock.mock.calls[0] as [Error];
    expect(capturedError).toBeInstanceOf(Error);
    expect(capturedError.message).toBe('Unknown object error in empty-obj-test');
  });
});

