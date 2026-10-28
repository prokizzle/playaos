import { Sentry } from '@/lib/sentry';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogContext {
  [key: string]: unknown;
}

function normalizeUnknownErrorMessage(error: unknown, context?: LogContext): string {
  const trimmedContext = typeof context?.context === 'string' ? context.context.trim() : '';
  const contextLabel = trimmedContext.length > 0 ? trimmedContext : 'unknown-context';

  if (error === null || error === undefined) {
    return `Unknown error in ${contextLabel}`;
  }

  if (typeof error === 'object') {
    const maybeCode =
      'code' in error ? String((error as { code?: unknown }).code ?? '').trim() : '';
    const maybeName =
      'name' in error ? String((error as { name?: unknown }).name ?? '').trim() : '';
    const type = maybeName || maybeCode || 'object';
    return `Unknown ${type} error in ${contextLabel}`;
  }

  return `Unknown ${typeof error} error in ${contextLabel}`;
}

function log(level: LogLevel, message: string, context?: LogContext) {
  if (__DEV__) {
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
    fn(`[${level.toUpperCase()}]`, message, context ?? '');
  }

  if (level === 'error' || level === 'warn') {
    Sentry.addBreadcrumb({
      category: 'app',
      message,
      level: level === 'error' ? 'error' : 'warning',
      data: context,
    });
  }
}

export const logger = {
  debug: (msg: string, ctx?: LogContext) => log('debug', msg, ctx),
  info: (msg: string, ctx?: LogContext) => log('info', msg, ctx),
  warn: (msg: string, ctx?: LogContext) => log('warn', msg, ctx),
  error: (msg: string, ctx?: LogContext) => log('error', msg, ctx),

  /**
   * Capture an exception to Sentry with optional context.
   * Normalizes plain error objects (e.g. Supabase PostgrestError) to an Error
   * so Sentry reports a real exception message instead of "Object captured with keys: ...".
   */
  captureException: (error: unknown, context?: LogContext) => {
    if (__DEV__) console.error('[EXCEPTION]', error, context ?? '');

    const extra: LogContext = { ...context };

    let sentryError: Error;
    if (error instanceof Error) {
      sentryError = error;
    } else if (
      error &&
      typeof error === 'object' &&
      'message' in error &&
      typeof (error as { message: unknown }).message === 'string'
    ) {
      const message = (error as { message: string }).message.trim();
      sentryError = new Error(message || normalizeUnknownErrorMessage(error, context));
      extra.originalError = error;
    } else {
      sentryError = new Error(
        error != null && typeof error !== 'object'
          ? String(error)
          : normalizeUnknownErrorMessage(error, context),
      );
      if (error !== undefined) extra.originalError = error;
    }

    Sentry.captureException(sentryError, { extra });
  },
};
