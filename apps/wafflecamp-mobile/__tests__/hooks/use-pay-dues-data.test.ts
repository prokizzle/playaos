import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fetchPayDuesData, usePayDuesData } from '@/hooks/use-pay-dues-data';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth-store';
import { createWrapper } from './test-utils';
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test' }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: vi.fn() }));
const response = {
  backend: 'legacy',
  year: 2026,
  hasPaidBaseDues: true,
  selectedDuesTier: 'supporter',
  transportMode: 'burner_air',
  widgets: [
    {
      id: 'w',
      category: 'dues',
      tier_key: 'supporter',
      widget_id: 'widget',
      label: null,
      is_active: true,
      year: 2026,
    },
  ],
  scholarship: { promoCode: 'CODE', discountAmount: 100 },
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue(response);
  vi.mocked(useAuthStore).mockImplementation((selector) =>
    selector({ session: { user: { id: 'user-1' } } } as never),
  );
});
it('loads authoritative dues preparation without direct storage', async () => {
  expect(await fetchPayDuesData()).toMatchObject({
    hasPaidBaseDues: true,
    initialTier: 'supporter',
    minTier: 'supporter',
    scholarship: response.scholarship,
    widgets: response.widgets,
    backend: 'legacy',
    year: 2026,
  });
  expect(api.get).toHaveBeenCalledWith('/api/member/pay-dues');
});
it('keeps optional absence explicit', async () => {
  vi.mocked(api.get).mockResolvedValue({
    ...response,
    selectedDuesTier: null,
    transportMode: null,
    scholarship: null,
    widgets: [],
  });
  expect(await fetchPayDuesData()).toMatchObject({
    initialTier: null,
    minTier: null,
    scholarship: null,
    widgets: [],
  });
});
it('does not manufacture state on server errors', async () => {
  vi.mocked(api.get).mockRejectedValue(new Error('failed'));
  await expect(fetchPayDuesData()).rejects.toThrow('failed');
});
it.each([
  null,
  { ...response, hasPaidBaseDues: undefined },
  { ...response, backend: 'playaos' },
  { ...response, selectedDuesTier: 'unknown' },
])('rejects incompatible responses %j', async (value) => {
  vi.mocked(api.get).mockResolvedValue(value);
  await expect(fetchPayDuesData()).rejects.toThrow();
});
it('runs the live authenticated hook', async () => {
  const { result } = renderHook(usePayDuesData, { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
});
it('does not request an unsigned-in account', () => {
  vi.mocked(useAuthStore).mockImplementation((selector) => selector({ session: null } as never));
  renderHook(usePayDuesData, { wrapper: createWrapper() });
  expect(api.get).not.toHaveBeenCalled();
});
