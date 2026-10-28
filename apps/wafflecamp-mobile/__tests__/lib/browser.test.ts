import { describe, it, expect, vi, beforeEach } from 'vitest';

const { openBrowserAsyncMock, loggerMock } = vi.hoisted(() => ({
  openBrowserAsyncMock: vi.fn(),
  loggerMock: { warn: vi.fn(), captureException: vi.fn() },
}));

vi.mock('expo-web-browser', () => ({
  openBrowserAsync: openBrowserAsyncMock,
}));

vi.mock('@/lib/logger', () => ({
  logger: loggerMock,
}));

import { openUrl } from '@/lib/browser';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('openUrl', () => {
  it('opens valid https URL', async () => {
    await openUrl('https://example.com');
    expect(openBrowserAsyncMock).toHaveBeenCalledWith('https://example.com');
  });

  it('opens valid http URL', async () => {
    await openUrl('http://example.com');
    expect(openBrowserAsyncMock).toHaveBeenCalledWith('http://example.com');
  });

  it('rejects null URL with warning', async () => {
    await openUrl(null);
    expect(openBrowserAsyncMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalled();
  });

  it('rejects undefined URL with warning', async () => {
    await openUrl(undefined);
    expect(openBrowserAsyncMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalled();
  });

  it('rejects empty string with warning', async () => {
    await openUrl('');
    expect(openBrowserAsyncMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalled();
  });

  it('rejects relative URL', async () => {
    await openUrl('/path/to/page');
    expect(openBrowserAsyncMock).not.toHaveBeenCalled();
  });

  it('rejects javascript: URL', async () => {
    await openUrl('javascript:alert(1)');
    expect(openBrowserAsyncMock).not.toHaveBeenCalled();
  });

  it('re-throws errors from openBrowserAsync', async () => {
    openBrowserAsyncMock.mockRejectedValueOnce(new Error('Browser failed'));
    await expect(openUrl('https://example.com')).rejects.toThrow('Browser failed');
  });
});
