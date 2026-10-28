import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createWrapper, createTestQueryClient } from './test-utils';
import { queryKeys } from '@/lib/query-keys';

const mocks = vi.hoisted(() => ({ get: vi.fn(), session: { user: { id: 'user-1' } } as { user: { id: string } } | null }));
vi.mock('@/lib/api', () => ({ api: { get: mocks.get } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test' }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (selector: (state: { session: typeof mocks.session }) => unknown) => selector({ session: mocks.session }) }));
import { importantDatesQueryOptions, useImportantDates } from '@/hooks/use-important-dates';

beforeEach(() => { vi.resetAllMocks(); mocks.session = { user: { id: 'user-1' } }; mocks.get.mockResolvedValue({ year: 2027, dates: [] }); });
describe('camp date API reads', () => {
  it('uses server-selected year and preserves ordered nullable rows', async () => {
    mocks.get.mockResolvedValueOnce({ year: 2027, dates: [{ id: 'd1', title: 'Opening', description: null, date: '2027-08-20' }, { id: 'd2', title: 'Closing', description: 'Pack up', date: '2027-09-01' }] });
    const client = createTestQueryClient();
    const result = await client.fetchQuery(importantDatesQueryOptions('user-1'));
    expect(mocks.get).toHaveBeenCalledWith('/api/member/important-dates');
    expect(result).toEqual([{ id: 'd1', title: 'Opening', description: null, date: '2027-08-20', is_visible: true }, { id: 'd2', title: 'Closing', description: 'Pack up', date: '2027-09-01', is_visible: true }]);
  });
  it('preserves an empty successful read and rejects failures', async () => {
    const client = createTestQueryClient();
    expect(await client.fetchQuery(importantDatesQueryOptions('user-1'))).toEqual([]);
    mocks.get.mockRejectedValueOnce(new Error('Rejected'));
    await expect(client.fetchQuery(importantDatesQueryOptions('user-2'))).rejects.toThrow('Rejected');
  });
  it('isolates API results from legacy year, account and host caches', () => {
    const client = createTestQueryClient();
    client.setQueryData(queryKeys.importantDates('user-1', 2026), ['old']);
    expect(client.getQueryData(importantDatesQueryOptions('user-1').queryKey)).toBeUndefined();
    expect(importantDatesQueryOptions('user-1').queryKey).not.toEqual(importantDatesQueryOptions('user-2').queryKey);
    expect(queryKeys.importantDatesApi('user-1', 'https://other.test')).not.toEqual(importantDatesQueryOptions('user-1').queryKey);
  });
  it('disables queries without a session', () => {
    mocks.session = null;
    expect(importantDatesQueryOptions('').enabled).toBe(false);
    const { result } = renderHook(() => useImportantDates(), { wrapper: createWrapper() });
    expect(result.current.data).toBeUndefined(); expect(mocks.get).not.toHaveBeenCalled();
  });
});
