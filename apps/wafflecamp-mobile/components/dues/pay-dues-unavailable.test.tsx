import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { logger } from '@/lib/logger';
import { PayDuesUnavailable } from './pay-dues-unavailable';

vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test', supabase: {} }));
vi.mock('@/lib/urls', () => ({
  URLS: { memberPayDues: 'https://app.wafflecamp.com/member/pay-dues' },
}));
vi.mock('@/lib/logger', () => ({ logger: { captureException: vi.fn() } }));
vi.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: 'white' } }),
  Text: ({ children, accessibilityRole }: { children: ReactNode; accessibilityRole?: 'alert' }) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
}));
beforeEach(() => vi.restoreAllMocks());
it.each([410, 426])(
  'offers safe authenticated website handoff for exact %s requirement',
  async (status) => {
    const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    render(
      <PayDuesUnavailable
        error={new ApiError('legacy', status, 'LEGACY_MOBILE_HOST_REQUIRED')}
        onRetry={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('Open camp website'));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith('https://app.wafflecamp.com/member/pay-dues'),
    );
    expect(open.mock.calls[0][0]).not.toContain('token');
  },
);
it.each([
  new Error('network'),
  new ApiError('auth', 401),
  new ApiError('server', 500),
  new ApiError('other', 426, 'OTHER'),
])('keeps failures in retry state without checkout handoff', (error) => {
  const retry = vi.fn();
  render(<PayDuesUnavailable error={error} onRetry={retry} />);
  expect(screen.queryByText('Open camp website')).toBeNull();
  fireEvent.click(screen.getByText('Try again'));
  expect(retry).toHaveBeenCalledOnce();
});
it('reports website failure and keeps recovery available', async () => {
  vi.spyOn(Linking, 'openURL').mockRejectedValue(new Error('blocked'));
  render(
    <PayDuesUnavailable
      error={new ApiError('legacy', 410, 'LEGACY_MOBILE_HOST_REQUIRED')}
      onRetry={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText('Open camp website'));
  await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  expect(logger.captureException).toHaveBeenCalledWith(expect.any(Error), {
    context: 'pay-dues-website',
  });
});
