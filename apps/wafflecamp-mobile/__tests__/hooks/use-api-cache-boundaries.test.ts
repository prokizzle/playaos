import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { profileQueryOptions } from '@/hooks/use-profile';
import { availableShiftsQueryOptions, myShiftsQueryOptions } from '@/hooks/use-shifts';
import { queryKeys } from '@/lib/query-keys';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test', supabase: {} }));
vi.mock('@/stores/auth-store', () => {
  // lib/event-scope reads the session with getState(); mirror whatever the hook mock returns.
  const useAuthStore = vi.fn();
  return {
    useAuthStore: Object.assign(useAuthStore, {
      getState: () => useAuthStore((state: unknown) => state) ?? { session: null },
    }),
  };
});
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
beforeEach(() => vi.resetAllMocks());
afterEach(() => { client.clear(); vi.useRealTimers(); });
it('does not hydrate a legacy or other-host profile snapshot', async () => {
  client.setQueryData(queryKeys.profile('me'), { id: 'legacy' });
  client.setQueryData(queryKeys.profileApi('me', 'https://other.test'), { id: 'other-host' });
  vi.mocked(api.get).mockImplementation(async (path) => path === '/api/member/profile' ? { id: 'verified' } : path === '/api/member/notifications' ? { topics: [] } : { emailMarketingOptIn: false });
  expect((await client.fetchQuery(profileQueryOptions('me'))).id).toBe('verified');
  expect(api.get).toHaveBeenCalledWith('/api/member/profile', expect.any(Object));
  expect(profileQueryOptions('other').queryKey).not.toEqual(profileQueryOptions('me').queryKey);
});
it.each([['available', availableShiftsQueryOptions, queryKeys.shiftsAvailable], ['my-shifts', myShiftsQueryOptions, queryKeys.shiftsMine]] as const)('does not hydrate old %s shifts and pins the request cutoff to its cache key', async (view, factory, legacy) => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2030, 7, 24, 23, 30));
  client.setQueryData(legacy('me'), { shifts: [{ id: 'legacy' }] });
  client.setQueryData(queryKeys.shiftsApi('me', 'https://other.test', null, view, '2030-08-24'), { shifts: [{ id: 'other-host' }] });
  const options = factory('me', null);
  expect(options.queryKey).toEqual(queryKeys.shiftsApi('me', 'https://api.test', null, view, '2030-08-24'));
  vi.setSystemTime(new Date(2030, 7, 25, 1, 30));
  vi.mocked(api.get).mockResolvedValue({ shifts: [] });
  expect(await client.fetchQuery(options)).toEqual({ shifts: [] });
  // No session here, so the scoped read is not bound to an account.
  expect(api.get).toHaveBeenCalledWith(`/api/member/shifts?type=${view}&date=2030-08-24`, {});
});
