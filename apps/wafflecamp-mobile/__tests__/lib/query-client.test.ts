import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { captureException: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { ApiError } from '@/lib/api';
import { logger } from '@/lib/logger';
import { queryClient } from '@/lib/query-client';

const reportMutationError = (error: unknown) => {
  const onError = queryClient.getDefaultOptions().mutations?.onError;
  if (!onError) throw new Error('No default mutation onError handler');
  // The remaining args are unused by the handler under test.
  (onError as (e: unknown, v: unknown, c: unknown, m: unknown) => void)(
    error,
    undefined,
    undefined,
    undefined,
  );
};

describe('queryClient default mutation onError', () => {
  it.each([400, 422])('does not report a rejected payload (%i) to Sentry', (status) => {
    vi.mocked(logger.captureException).mockClear();
    reportMutationError(new ApiError('Birthday must be a real date', status));
    expect(logger.captureException).not.toHaveBeenCalled();
  });

  it('reports a server fault to Sentry', () => {
    vi.mocked(logger.captureException).mockClear();
    const error = new ApiError('Request failed (500)', 500);
    reportMutationError(error);
    expect(logger.captureException).toHaveBeenCalledWith(error, { context: 'mutation' });
  });

  it('reports a non-ApiError to Sentry', () => {
    vi.mocked(logger.captureException).mockClear();
    const error = new Error('boom');
    reportMutationError(error);
    expect(logger.captureException).toHaveBeenCalledWith(error, { context: 'mutation' });
  });
});
