import { logger } from '@/lib/logger';
import { apiBaseUrl, supabase } from './supabase';

interface ApiRequestContext {
  apiBaseUrl: string;
  method: string;
  path: string;
  url: string;
}

interface ApiErrorBody {
  error?: string;
  message?: string;
  code?: string;
  details?: unknown;
}

/**
 * Error carrying the HTTP status of a failed request, so callers can tell a
 * server fault from a rejected payload without pattern-matching messages.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /** The error body's `details`, unvalidated: parse it before use (e.g. 409 EVENT_REQUIRED candidates). */
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * 400/422 mean the payload was rejected — expected while a form is mid-edit,
 * so these are warnings rather than Sentry-worthy errors.
 */
export function isValidationStatus(status: number): boolean {
  return status === 400 || status === 422;
}

export class ApiRequestContextError extends Error {
  constructor() {
    super('The account or pending request changed. Your edit has not been sent.');
    this.name = 'ApiRequestContextError';
  }
}

async function getAuthToken(expectedAuthUserId?: string): Promise<string | null> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error) {
    logger.captureException(error, { context: 'api-get-session' });
    throw new Error('Unable to authenticate. Please sign in again.');
  }
  if (expectedAuthUserId !== undefined && session?.user.id !== expectedAuthUserId) {
    throw new ApiRequestContextError();
  }
  return session?.access_token ?? null;
}

async function getAuthHeaders(expectedAuthUserId?: string): Promise<Record<string, string>> {
  const token = await getAuthToken(expectedAuthUserId);
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

interface RefreshResult {
  token: string | null;
  /**
   * True when refresh failed because there is no session at all
   * (AuthSessionMissingError) rather than the refresh token being rejected.
   * "Missing" usually means a request raced ahead of sign-in; a rejected token
   * means a genuine expiry. Callers use this to decide whether to force a
   * sign-out.
   */
  sessionMissing: boolean;
}

/**
 * Force a token refresh after a 401. Returns the new access token, or null with
 * a `sessionMissing` flag when refresh failed.
 */
async function refreshAccessToken(expectedAuthUserId?: string): Promise<RefreshResult> {
  if (expectedAuthUserId !== undefined) await getAuthToken(expectedAuthUserId);
  const {
    data: { session },
    error,
  } = await supabase.auth.refreshSession();
  if (expectedAuthUserId !== undefined && session?.user.id !== expectedAuthUserId) {
    throw new ApiRequestContextError();
  }
  if (error || !session?.access_token) {
    const message = error?.message ?? '';
    const sessionMissing =
      error?.name === 'AuthSessionMissingError' ||
      message.toLowerCase().includes('auth session missing');
    logger.warn('Token refresh failed after 401', {
      context: 'api-refresh-session',
      error: message,
      sessionMissing,
    });
    return { token: null, sessionMissing };
  }
  return { token: session.access_token, sessionMissing: false };
}

const UNEXPECTED_RESPONSE_MESSAGE = 'The server returned an unexpected response. Please try again.';

const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';
const AUTH_FAILURE_AFTER_REFRESH_MESSAGE =
  'Authorization failed after refreshing your session. Please sign in again.';

/**
 * Terminal handler for an unrecoverable 401.
 *
 * When `shouldSignOut` is true, clears the local session so the auth listener
 * emits SIGNED_OUT → store session goes null → AuthGate routes to the
 * welcome/login screen. Scope 'local' because the token is already invalid.
 *
 * `shouldSignOut` must be false when the 401 came from a request that raced
 * ahead of sign-in (no session yet — refresh reported AuthSessionMissingError).
 * Signing out there would wipe a session that OAuth/setSession is in the middle
 * of establishing and bounce the user straight back to login. Always throws.
 */
async function failSessionExpired(
  shouldSignOut: boolean,
  message = SESSION_EXPIRED_MESSAGE,
): Promise<never> {
  if (shouldSignOut) {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch (error) {
      logger.warn('Local sign-out after session expiry failed', {
        context: 'api-session-expired',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  throw new Error(message);
}

function createApiRequestContext(path: string, method: string): ApiRequestContext {
  return {
    apiBaseUrl,
    method,
    path,
    url: `${apiBaseUrl}${path}`,
  };
}

function hasAuthorizationHeader(headers: HeadersInit): boolean {
  return new Headers(headers).has('Authorization');
}

function isApiErrorBody(body: unknown): body is ApiErrorBody {
  if (!body || typeof body !== 'object') {
    return false;
  }

  const candidate = body as Record<string, unknown>;
  const error = candidate.error;
  const message = candidate.message;

  return (
    (error === undefined || typeof error === 'string') &&
    (message === undefined || typeof message === 'string') &&
    (candidate.code === undefined || typeof candidate.code === 'string')
  );
}

function extractErrorMessage(body: unknown): string | null {
  if (!isApiErrorBody(body)) {
    return null;
  }

  const error = body.error?.trim();
  if (error) {
    return error;
  }

  const message = body.message?.trim();
  return message || null;
}

function logApiRequestStart(
  context: ApiRequestContext,
  headers: HeadersInit,
  body?: BodyInit | null,
) {
  if (!__DEV__) return;

  logger.debug('API request start', {
    ...context,
    hasAuthHeader: hasAuthorizationHeader(headers),
    hasBody: body !== undefined && body !== null,
  });
}

function logApiResponse(context: ApiRequestContext, response: Response, text: string) {
  if (!__DEV__) return;

  logger.debug('API response received', {
    ...context,
    ok: response.ok,
    status: response.status,
    responseBytes: text.length,
  });
}

function isNetworkFetchError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes('network request failed') || message.includes('failed to fetch');
}

function toNetworkError(): Error {
  return new Error('Network error. Please check your connection and try again.');
}

async function readResponseText(
  response: Response,
  requestContext: ApiRequestContext,
  context: 'api-request-network-failure' | 'api-upload-network-failure',
): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    if (isNetworkFetchError(error)) {
      logger.warn('API response read failed due to network error', {
        context,
        ...requestContext,
      });
      throw toNetworkError();
    }
    throw error;
  }
}

/** Shared response parsing: read body text, parse JSON, throw on errors. */
function parseResponseBody(
  text: string,
  ok: boolean,
  status: number,
  requestContext: ApiRequestContext,
): { body: unknown } {
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    if (!ok) {
      throw new ApiError(`Request failed (${status})`, status);
    }
    logger.error('API request non-JSON response', { ...requestContext, status });
    // The path stays in the Sentry log above — it must not reach the user.
    throw new Error(UNEXPECTED_RESPONSE_MESSAGE);
  }

  if (!ok) {
    const message = extractErrorMessage(body) ?? `Request failed (${status})`;
    if (isValidationStatus(status)) {
      logger.warn('API request rejected payload', { ...requestContext, status, message });
    } else {
      logger.error('API request failed', { ...requestContext, status, message });
    }
    const errorBody = isApiErrorBody(body) ? body : undefined;
    throw new ApiError(message, status, errorBody?.code, errorBody?.details);
  }

  return { body };
}

async function fetchWithNetworkErrorHandling(
  url: string,
  init: RequestInit,
  requestContext: ApiRequestContext,
  failureContext: 'api-request-network-failure' | 'api-upload-network-failure',
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (isNetworkFetchError(error)) {
      const message =
        failureContext === 'api-upload-network-failure'
          ? 'API upload failed due to network error'
          : 'API request failed due to network error';
      logger.warn(message, { context: failureContext, ...requestContext });
      throw toNetworkError();
    }
    throw error;
  }
}

export interface ApiRequestOptions {
  signal?: AbortSignal;
  expectedAuthUserId?: string;
  isCurrent?: () => boolean;
}

async function request<T>(path: string, options: RequestInit & ApiRequestOptions = {}): Promise<T> {
  const { expectedAuthUserId, isCurrent, ...fetchOptions } = options;
  const assertCurrent = () => {
    if (isCurrent && !isCurrent()) throw new ApiRequestContextError();
  };
  assertCurrent();
  const headers = await getAuthHeaders(expectedAuthUserId);
  assertCurrent();
  const requestContext = createApiRequestContext(path, fetchOptions.method ?? 'GET');
  logApiRequestStart(requestContext, { ...headers, ...fetchOptions.headers }, fetchOptions.body);

  let response = await fetchWithNetworkErrorHandling(
    requestContext.url,
    { ...fetchOptions, headers: { ...headers, ...fetchOptions.headers } },
    requestContext,
    'api-request-network-failure',
  );

  // Recover credentials once for authenticated member APIs. Bound mutations
  // keep their initiating identity through refresh and never sign out a
  // replacement account that became active while the request was in flight.
  if (response.status === 401) {
    assertCurrent();
    const { token: freshToken, sessionMissing } = await refreshAccessToken(expectedAuthUserId);
    assertCurrent();
    if (!freshToken) {
      if (expectedAuthUserId !== undefined) throw new ApiRequestContextError();
      // sessionMissing → a request raced ahead of sign-in; don't sign out (that
      // would bounce an in-progress sign-in). A rejected refresh token is a real
      // expiry → sign out so AuthGate routes to login.
      await failSessionExpired(!sessionMissing);
    }
    // Merge caller headers first so the refreshed Authorization always wins.
    const retryHeaders = {
      ...headers,
      ...fetchOptions.headers,
      Authorization: `Bearer ${freshToken}`,
    };
    response = await fetchWithNetworkErrorHandling(
      requestContext.url,
      { ...fetchOptions, headers: retryHeaders },
      requestContext,
      'api-request-network-failure',
    );
    if (response.status === 401) {
      // Unbound calls retain their existing session-expiry recovery. Bound
      // requests cannot sign out a replacement account after a delayed response.
      if (expectedAuthUserId !== undefined) throw new ApiRequestContextError();
      await failSessionExpired(true, AUTH_FAILURE_AFTER_REFRESH_MESSAGE);
    }
  }

  const text = await readResponseText(response, requestContext, 'api-request-network-failure');
  logApiResponse(requestContext, response, text);
  const { body } = parseResponseBody(text, response.ok, response.status, requestContext);
  return body as T;
}

export const api = {
  get: <T>(path: string, options?: ApiRequestOptions) => request<T>(path, options),

  post: <T>(path: string, data?: unknown, options?: ApiRequestOptions) =>
    request<T>(path, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
      ...options,
    }),

  put: <T>(path: string, data?: unknown, options?: ApiRequestOptions) =>
    request<T>(path, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
      ...options,
    }),

  patch: <T>(path: string, data?: unknown, options?: ApiRequestOptions) =>
    request<T>(path, {
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
      signal: options?.signal,
      ...options,
    }),

  delete: <T>(path: string, data?: unknown, options?: ApiRequestOptions) =>
    request<T>(path, {
      method: 'DELETE',
      body: data ? JSON.stringify(data) : undefined,
      ...options,
    }),

  /**
   * Upload a file via multipart/form-data. Does NOT set Content-Type — fetch
   * derives it from FormData.
   *
   * Accepts either a `FormData` instance or a factory that builds one on
   * demand. The factory form is required when the call may need to retry after
   * a 401 (FormData is a single-use stream — once consumed by the first
   * request it cannot be replayed).
   */
  upload: async <T>(
    path: string,
    formData: FormData | (() => FormData | Promise<FormData>),
  ): Promise<T> => {
    const canRebuildBody = typeof formData === 'function';
    const buildFormData = canRebuildBody ? formData : () => formData;
    const token = await getAuthToken();
    const requestContext = createApiRequestContext(path, 'POST');
    const authHeaders = (t: string | null): Record<string, string> =>
      t ? { Authorization: `Bearer ${t}` } : {};

    let response = await fetchWithNetworkErrorHandling(
      requestContext.url,
      { method: 'POST', headers: authHeaders(token), body: await buildFormData() },
      requestContext,
      'api-upload-network-failure',
    );

    if (response.status === 401) {
      // FormData is a single-use stream — only retry when the caller passed a
      // factory that can rebuild it. Otherwise surface session-expired so the
      // caller knows to re-authenticate. A 401 with no token sent is the same
      // stale/missing-session case — never leak the server's raw 401 text.
      if (!canRebuildBody) {
        // Can't replay the body to retry. Sign out only if we actually sent a
        // token (real expiry); a no-token 401 is a pre-sign-in race.
        await failSessionExpired(Boolean(token));
      }
      const { token: freshToken, sessionMissing } = await refreshAccessToken();
      if (!freshToken) {
        await failSessionExpired(!sessionMissing);
      }
      response = await fetchWithNetworkErrorHandling(
        requestContext.url,
        { method: 'POST', headers: authHeaders(freshToken), body: await buildFormData() },
        requestContext,
        'api-upload-network-failure',
      );
      if (response.status === 401) {
        await failSessionExpired(true, AUTH_FAILURE_AFTER_REFRESH_MESSAGE);
      }
    }

    const text = await readResponseText(response, requestContext, 'api-upload-network-failure');
    logApiResponse(requestContext, response, text);
    const { body } = parseResponseBody(text, response.ok, response.status, requestContext);
    return body as T;
  },
};
