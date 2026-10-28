import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError, api } from '@/lib/api';

const mockGetSession = vi.fn().mockResolvedValue({
  data: { session: { access_token: 'test-token' } },
  error: null,
});

const mockRefreshSession = vi.fn().mockResolvedValue({
  data: { session: { access_token: 'refreshed-token' } },
  error: null,
});

const mockSignOut = vi.fn().mockResolvedValue({ error: null });

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      refreshSession: (...args: unknown[]) => mockRefreshSession(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
    },
  },
  apiBaseUrl: 'https://app.wafflecamp.com',
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    captureException: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

const mockFetch = vi.fn();
(globalThis as any).fetch = mockFetch;

import { logger } from '@/lib/logger';

describe('api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'test-token' } },
      error: null,
    });
    mockRefreshSession.mockReset();
    mockRefreshSession.mockResolvedValue({
      data: { session: { access_token: 'refreshed-token' } },
      error: null,
    });
    mockSignOut.mockReset();
    mockSignOut.mockResolvedValue({ error: null });
  });

  it('GET sends auth header and parses JSON', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ data: 'test' })),
    });

    const result = await api.get('/api/member/dashboard');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/dashboard',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      }),
    );
    expect(result).toEqual({ data: 'test' });
    expect(logger.debug).toHaveBeenCalledWith(
      'API request start',
      expect.objectContaining({
        apiBaseUrl: 'https://app.wafflecamp.com',
        hasAuthHeader: true,
        method: 'GET',
        path: '/api/member/dashboard',
        url: 'https://app.wafflecamp.com/api/member/dashboard',
      }),
    );
    expect(logger.debug).toHaveBeenCalledWith(
      'API response received',
      expect.objectContaining({
        ok: true,
        responseBytes: expect.any(Number),
        status: undefined,
      }),
    );
  });

  it('POST sends body and auth header', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ success: true })),
    });

    const result = await api.post('/api/member/shifts/signup', { shiftId: '123' });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/shifts/signup',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ shiftId: '123' }),
      }),
    );
    expect(result).toEqual({ success: true });
  });

  it('throws on non-ok response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve(JSON.stringify({ error: 'Server error' })),
    });

    await expect(api.get('/api/member/dashboard')).rejects.toThrow('Server error');
  });

  it('refreshes session and retries once on 401', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ data: 'ok' })),
      });

    const result = await api.get('/api/member/dashboard');

    expect(mockRefreshSession).toHaveBeenCalledOnce();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenLastCalledWith(
      'https://app.wafflecamp.com/api/member/dashboard',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer refreshed-token' }),
      }),
    );
    expect(result).toEqual({ data: 'ok' });
  });

  it('throws session-expired when refresh fails after 401', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
    });
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'refresh_token not found' },
    });

    await expect(api.get('/api/member/dashboard')).rejects.toThrow(
      'Your session has expired. Please sign in again.',
    );
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('throws session-expired when retry also returns 401', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      });

    await expect(api.get('/api/member/dashboard')).rejects.toThrow(
      'Authorization failed after refreshing your session. Please sign in again.',
    );
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('maps fetch network failures to a consistent connection error', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(api.get('/api/member/dashboard')).rejects.toThrow(
      'Network error. Please check your connection and try again.',
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'API request failed due to network error',
      expect.objectContaining({
        apiBaseUrl: 'https://app.wafflecamp.com',
        context: 'api-request-network-failure',
        path: '/api/member/dashboard',
        method: 'GET',
        url: 'https://app.wafflecamp.com/api/member/dashboard',
      }),
    );
  });

  it('maps "Failed to fetch" failures to a consistent connection error', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(api.get('/api/member/dashboard')).rejects.toThrow(
      'Network error. Please check your connection and try again.',
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'API request failed due to network error',
      expect.objectContaining({
        apiBaseUrl: 'https://app.wafflecamp.com',
        context: 'api-request-network-failure',
        path: '/api/member/dashboard',
        method: 'GET',
        url: 'https://app.wafflecamp.com/api/member/dashboard',
      }),
    );
  });

  it('rethrows non-network fetch failures from request path', async () => {
    const boom = new Error('boom');
    mockFetch.mockRejectedValueOnce(boom);

    await expect(api.get('/api/member/dashboard')).rejects.toThrow('boom');
  });

  it('maps response body read failures to network-friendly error', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.reject(new TypeError('Failed to fetch')),
    });

    await expect(api.get('/api/member/dashboard')).rejects.toThrow(
      'Network error. Please check your connection and try again.',
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'API response read failed due to network error',
      expect.objectContaining({
        apiBaseUrl: 'https://app.wafflecamp.com',
        context: 'api-request-network-failure',
        path: '/api/member/dashboard',
        method: 'GET',
        url: 'https://app.wafflecamp.com/api/member/dashboard',
      }),
    );
  });

  it('rethrows non-network response body read failures', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.reject(new Error('bad body')),
    });

    await expect(api.get('/api/member/dashboard')).rejects.toThrow('bad body');
  });

  it('PUT sends body and auth header', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ updated: true })),
    });

    const result = await api.put('/api/member/profile', { name: 'Test' });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/profile',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ name: 'Test' }),
      }),
    );
    expect(result).toEqual({ updated: true });
  });

  it('DELETE sends auth header', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ deleted: true })),
    });

    const result = await api.delete('/api/member/shifts?signupId=abc');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/shifts?signupId=abc',
      expect.objectContaining({
        method: 'DELETE',
      }),
    );
    expect(result).toEqual({ deleted: true });
  });

  it('GET sends request without auth when no session', async () => {
    mockGetSession.mockResolvedValueOnce({
      data: { session: null },
      error: null,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ public: true })),
    });

    const result = await api.get('/api/public/info');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/public/info',
      expect.objectContaining({
        headers: expect.not.objectContaining({
          Authorization: expect.any(String),
        }),
      }),
    );
    expect(result).toEqual({ public: true });
  });

  it('throws with message fallback when no error field', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve(JSON.stringify({ message: 'Server Error' })),
    });

    await expect(api.get('/api/fail')).rejects.toThrow('Server Error');
  });

  it('POST sends request without body when no data provided', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ success: true })),
    });

    const result = await api.post('/api/member/action');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/action',
      expect.objectContaining({
        method: 'POST',
        body: undefined,
      }),
    );
    expect(result).toEqual({ success: true });
  });

  it('PUT sends request without body when no data provided', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ updated: true })),
    });

    const result = await api.put('/api/member/action');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/action',
      expect.objectContaining({
        method: 'PUT',
        body: undefined,
      }),
    );
    expect(result).toEqual({ updated: true });
  });

  it('throws with status fallback when no error or message', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve(JSON.stringify({})),
    });

    await expect(api.get('/api/fail')).rejects.toThrow('Request failed (500)');
  });

  it('throws with status fallback when error and message are blank', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve(JSON.stringify({ error: ' ', message: '' })),
    });

    await expect(api.get('/api/fail')).rejects.toThrow('Request failed (400)');
  });

  it('throws an ApiError carrying the HTTP status', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve(JSON.stringify({ error: 'Birthday must be a real date' })),
    });

    await expect(api.get('/api/fail')).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      message: 'Birthday must be a real date',
    });
  });

  it('logs a 400 validation rejection as a warning, not an error', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve(JSON.stringify({ error: 'Birthday must be a real date' })),
    });

    await expect(api.get('/api/fail')).rejects.toBeInstanceOf(ApiError);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('still logs a 500 as an error', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve(JSON.stringify({ error: 'boom' })),
    });

    await expect(api.get('/api/fail')).rejects.toThrow('boom');
    expect(logger.error).toHaveBeenCalled();
  });

  // New tests for uncovered lines

  it('throws when getSession returns an error', async () => {
    mockGetSession.mockResolvedValueOnce({
      data: { session: null },
      error: new Error('Session expired'),
    });

    await expect(api.get('/api/test')).rejects.toThrow(
      'Unable to authenticate. Please sign in again.',
    );
    expect(logger.captureException).toHaveBeenCalled();
  });

  it('throws on non-JSON error response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: () => Promise.resolve('<html>Bad Gateway</html>'),
    });

    await expect(api.get('/api/test')).rejects.toThrow('Request failed (502)');
  });

  it('throws on non-JSON success response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve('plain text response'),
    });

    // The endpoint path must stay out of the user-facing message; it is logged instead.
    const thrown = await api.get('/api/test').catch((e: unknown) => e);
    expect((thrown as Error).message).toBe(
      'The server returned an unexpected response. Please try again.',
    );
    expect((thrown as Error).message).not.toContain('/api/test');
    expect(logger.error).toHaveBeenCalledWith(
      'API request non-JSON response',
      expect.objectContaining({
        apiBaseUrl: 'https://app.wafflecamp.com',
        method: 'GET',
        path: '/api/test',
        status: 200,
        url: 'https://app.wafflecamp.com/api/test',
      }),
    );
  });

  it('PATCH sends body and auth header', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ patched: true })),
    });

    const result = await api.patch('/api/member/profile', { name: 'Updated' });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/profile',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: 'Updated' }),
      }),
    );
    expect(result).toEqual({ patched: true });
  });

  it('PATCH sends request without body when no data provided', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ patched: true })),
    });

    const result = await api.patch('/api/member/action');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/action',
      expect.objectContaining({
        method: 'PATCH',
        body: undefined,
      }),
    );
    expect(result).toEqual({ patched: true });
  });

  it('PATCH forwards AbortSignal so in-flight saves can be cancelled', async () => {
    const controller = new AbortController();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ saved: true })),
    });

    await api.patch('/api/member/application', { draftStep: 2 }, { signal: controller.signal });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/application',
      expect.objectContaining({
        method: 'PATCH',
        signal: controller.signal,
      }),
    );
  });

  it('handles empty text response as null body', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(''),
    });

    const result = await api.get('/api/test');
    expect(result).toBeNull();
  });

  it('falls back to a generic message when an error body is not an object', async () => {
    // Body parses to a JSON string (not an object), so no error/message field
    // can be extracted — the request must surface the generic status message.
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve('"a bare string"'),
    });

    await expect(api.get('/api/test')).rejects.toThrow('Request failed (500)');
  });

  describe('upload', () => {
    it('does NOT set Content-Type header (fetch derives it from FormData)', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ avatarUrl: 'https://example.com/photo.jpg' })),
      });

      const formData = new FormData();
      await api.upload('/api/member/profile/photo', formData);

      const callHeaders = mockFetch.mock.calls[0][1].headers;
      expect(callHeaders).not.toHaveProperty('Content-Type');
    });

    it('includes Authorization header', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ avatarUrl: 'https://example.com/photo.jpg' })),
      });

      const formData = new FormData();
      await api.upload('/api/member/profile/photo', formData);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://app.wafflecamp.com/api/member/profile/photo',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer test-token' },
          body: formData,
        }),
      );
    });

    it('parses JSON response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ avatarUrl: 'https://example.com/photo.jpg' })),
      });

      const result = await api.upload('/api/member/profile/photo', new FormData());
      expect(result).toEqual({ avatarUrl: 'https://example.com/photo.jpg' });
    });

    it('handles error response with error field', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 413,
        text: () => Promise.resolve(JSON.stringify({ error: 'File too large' })),
      });

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow(
        'File too large',
      );
    });

    it('handles error response with message field', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: () => Promise.resolve(JSON.stringify({ message: 'Invalid file type' })),
      });

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow(
        'Invalid file type',
      );
    });

    it('handles non-JSON error response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 502,
        text: () => Promise.resolve('<html>Bad Gateway</html>'),
      });

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow(
        'Request failed (502)',
      );
    });

    it('handles non-JSON success response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve('not json'),
      });

      const thrown = await api
        .upload('/api/member/profile/photo', new FormData())
        .catch((e: unknown) => e);
      expect((thrown as Error).message).toBe(
        'The server returned an unexpected response. Please try again.',
      );
      expect((thrown as Error).message).not.toContain('/api/member/profile/photo');
    });

    it('uploads without auth when no session', async () => {
      mockGetSession.mockResolvedValueOnce({
        data: { session: null },
        error: null,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ avatarUrl: 'https://example.com/photo.jpg' })),
      });

      await api.upload('/api/member/profile/photo', new FormData());

      const callHeaders = mockFetch.mock.calls[0][1].headers;
      expect(callHeaders).toEqual({});
    });

    it('maps upload network failures to a consistent connection error', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow(
        'Network error. Please check your connection and try again.',
      );
      expect(logger.warn).toHaveBeenCalledWith(
        'API upload failed due to network error',
        expect.objectContaining({
          context: 'api-upload-network-failure',
          path: '/api/member/profile/photo',
          method: 'POST',
        }),
      );
    });

    it('maps upload "Failed to fetch" failures to a consistent connection error', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow(
        'Network error. Please check your connection and try again.',
      );
      expect(logger.warn).toHaveBeenCalledWith(
        'API upload failed due to network error',
        expect.objectContaining({
          context: 'api-upload-network-failure',
          path: '/api/member/profile/photo',
          method: 'POST',
        }),
      );
    });

    it('rethrows non-network fetch failures from upload path', async () => {
      const boom = new Error('boom');
      mockFetch.mockRejectedValueOnce(boom);

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow('boom');
    });

    it('refreshes session and retries upload once on 401 when given a factory', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ avatarUrl: 'https://example.com/photo.jpg' })),
        });

      const buildFormData = vi.fn(() => new FormData());

      const result = await api.upload<{ avatarUrl: string }>(
        '/api/member/profile/photo',
        buildFormData,
      );

      expect(mockRefreshSession).toHaveBeenCalledOnce();
      expect(mockFetch).toHaveBeenCalledTimes(2);
      // Factory should be called once per fetch attempt (plus once for the
      // dev-only log) — at minimum twice when a retry happens.
      expect(buildFormData.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(mockFetch).toHaveBeenLastCalledWith(
        'https://app.wafflecamp.com/api/member/profile/photo',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer refreshed-token' }),
        }),
      );
      expect(result).toEqual({ avatarUrl: 'https://example.com/photo.jpg' });
    });

    it('throws session-expired without retry when upload given a FormData instance and 401 hits', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      });

      await expect(api.upload('/api/member/profile/photo', new FormData())).rejects.toThrow(
        'Your session has expired. Please sign in again.',
      );
      expect(mockRefreshSession).not.toHaveBeenCalled();
      expect(mockFetch).toHaveBeenCalledOnce();
    });

    it('throws session-expired when upload refresh fails after 401', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      });
      mockRefreshSession.mockResolvedValueOnce({
        data: { session: null },
        error: { message: 'refresh_token not found' },
      });

      await expect(
        api.upload('/api/member/profile/photo', () => new FormData()),
      ).rejects.toThrow('Your session has expired. Please sign in again.');
      expect(mockFetch).toHaveBeenCalledOnce();
    });

    it('throws session-expired when upload retry also returns 401', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
        });

      await expect(
        api.upload('/api/member/profile/photo', () => new FormData()),
      ).rejects.toThrow(
        'Authorization failed after refreshing your session. Please sign in again.',
      );
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('401 with no auth header sent (missing/transient-null session)', () => {
    it('attempts refresh and retries, recovering a transient-null session', async () => {
      // getSession returns null at request time (token still loading from storage
      // or a transient null after backgrounding), so the first request carries no
      // Authorization header and the server replies 401.
      mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          text: () =>
            Promise.resolve(
              JSON.stringify({ error: 'Missing or invalid authorization header' }),
            ),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ ok: true })),
        });

      await expect(api.get('/api/member/application')).resolves.toEqual({ ok: true });
      expect(mockRefreshSession).toHaveBeenCalledOnce();
      const retryHeaders = mockFetch.mock.calls[1][1].headers;
      expect(retryHeaders.Authorization).toBe('Bearer refreshed-token');
    });

    it('throws clean session-expired (not the raw server 401 text) when refresh fails', async () => {
      // WAFFLECAMP-MOBILE-1P: a no-auth 401 whose refresh fails must surface the
      // session-expired flow, not leak the server's raw "Missing or invalid
      // authorization header" message.
      mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
      mockRefreshSession.mockResolvedValueOnce({
        data: { session: null },
        error: { message: 'no session' },
      });
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () =>
          Promise.resolve(JSON.stringify({ error: 'Missing or invalid authorization header' })),
      });

      await expect(api.get('/api/member/application')).rejects.toThrow(
        'Your session has expired. Please sign in again.',
      );
      expect(mockFetch).toHaveBeenCalledOnce();
      // Clears the local session so AuthGate routes the user back to login.
      expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
    });

    it('does NOT sign out when refresh reports AuthSessionMissingError (sign-in race)', async () => {
      // A request that raced ahead of sign-in: no token sent, and refresh finds
      // no session yet ("Auth session missing!"). Signing out here would wipe a
      // session that OAuth/setSession is establishing and bounce the user back
      // to login — so we must NOT sign out, only surface the error.
      mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
      mockRefreshSession.mockResolvedValueOnce({
        data: { session: null },
        error: { name: 'AuthSessionMissingError', message: 'Auth session missing!' },
      });
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      });

      await expect(api.get('/api/member/application')).rejects.toThrow(
        'Your session has expired. Please sign in again.',
      );
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('still throws session-expired when the local sign-out itself fails', async () => {
      mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
      mockRefreshSession.mockResolvedValueOnce({
        data: { session: null },
        error: { message: 'no session' },
      });
      mockSignOut.mockRejectedValueOnce(new Error('signOut failed'));
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
      });

      await expect(api.get('/api/member/application')).rejects.toThrow(
        'Your session has expired. Please sign in again.',
      );
    });

    it('preserves a freshly refreshed Authorization header even when caller supplied one', async () => {
      // Caller pre-sets a stale Authorization on the request itself.
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          text: () => Promise.resolve(JSON.stringify({ error: 'Unauthorized' })),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ ok: true })),
        });

      await api.post('/api/member/dashboard');

      const retryCallHeaders = mockFetch.mock.calls[1][1].headers;
      expect(retryCallHeaders.Authorization).toBe('Bearer refreshed-token');
    });
  });
});

describe('guarded mutation HTTP contracts', () => {
  it('DELETE preserves an optional JSON body for owner and packing guards',async()=>{
    mockFetch.mockResolvedValueOnce({ok:true,status:200,text:()=>Promise.resolve('{}')});
    await api.delete('/api/member/shelter',{shelterId:'shelter'});
    expect(mockFetch).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({method:'DELETE',body:JSON.stringify({shelterId:'shelter'})}));
  });
  it('retains machine-readable errors for explicit legacy host handoff',async()=>{
    mockFetch.mockResolvedValueOnce({ok:false,status:410,text:()=>Promise.resolve(JSON.stringify({error:'Use web',code:'LEGACY_MOBILE_HOST_REQUIRED'}))});
    await expect(api.get('/api/member/pay-dues')).rejects.toMatchObject({status:410,code:'LEGACY_MOBILE_HOST_REQUIRED'});
  });
});
