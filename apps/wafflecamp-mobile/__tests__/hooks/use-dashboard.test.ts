import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { dashboardQueryOptions } from '@/hooks/use-dashboard';
import { fetchDashboard } from '@/lib/services/dashboard-requests';
import { queryKeys } from '@/lib/query-keys';
import { localDateKey } from '@/lib/camp-year';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test' }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: vi.fn() }));
const data = () => ({
  year: 2027, failedSections: [], profile: { id: 'me', name: 'Cat', email: null, role: 'member', status: 'active', playaName: null, homeCity: null, profilePhotoUrl: null, isAttendingThisYear: true },
  hasPaidBaseDues: true, payment: { status: 'partial', amountOwed: 500, amountPaid: 100, remaining: 400 },
  shelter: { id: 's', name: null, type: 'rv' },
  upcomingShifts: [{ id: 'signup', date: '2027-08-20', startTime: '', endTime: '', type: null }],
  unsignedDocumentsCount: 1, importantDates: [{ id: 'date', title: 'Packing', date: '2027-08-20', description: null, category: null }], referralLink: null,
});
beforeEach(() => { vi.resetAllMocks(); vi.mocked(api.get).mockResolvedValue(data()); });
afterEach(() => vi.useRealTimers());
it('isolates API snapshots by account, backend host, and local day under the existing invalidation prefix', () => {
  const options = dashboardQueryOptions('me');
  expect(options.queryKey).toEqual(['dashboard', 'api-v1', 'me', 'https://api.test', localDateKey()]);
  expect(options.queryKey).not.toEqual(queryKeys.dashboard('me'));
  expect(queryKeys.dashboardApi('other', 'https://api.test', localDateKey())).not.toEqual(options.queryKey);
  expect(queryKeys.dashboardApi('me', 'https://other.test', localDateKey())).not.toEqual(options.queryKey);
  expect(options.queryKey.slice(0, 1)).toEqual(queryKeys.dashboardAll());
});
it('disables missing-account reads', () => expect(dashboardQueryOptions('').enabled).toBe(false));
it('requests a local-day cutoff instead of selecting the camp year on device', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 7, 15, 23, 30));
  const options = dashboardQueryOptions('me');
  await options.queryFn?.({ queryKey: options.queryKey, signal: new AbortController().signal, meta: undefined, client: undefined } as never);
  expect(api.get).toHaveBeenCalledWith('/api/member/dashboard?dateFrom=2026-08-15');
});
it('restores failure metadata and normalizes nullable display fields', async () => {
  vi.mocked(api.get).mockResolvedValue({ ...data(), failedSections: ['documents', 'shifts'] });
  const result = await fetchDashboard('2027-08-19');
  expect(result.failedSections).toEqual(new Set(['documents', 'shifts']));
  expect(result.shelter?.name).toBeUndefined(); expect(result.profile.email).toBeUndefined();
  expect(result.upcomingShifts[0].type).toBeUndefined(); expect(result.importantDates[0].description).toBeUndefined();
  expect(result.referralLink).toBe(''); expect(result.payment?.remaining).toBe(400);
});
it('keeps absent amounts unknown and missing rows absent', async () => {
  vi.mocked(api.get).mockResolvedValue({ ...data(), payment: { status: 'paid', amountOwed: null, amountPaid: null, remaining: null }, shelter: null });
  const result = await fetchDashboard('2027-08-19');
  expect(result.payment?.remaining).toBeUndefined(); expect(result.payment?.amountOwed).toBeUndefined(); expect(result.shelter).toBeUndefined();
  vi.mocked(api.get).mockResolvedValue({ ...data(), payment: null }); expect((await fetchDashboard('2027-08-19')).payment).toBeUndefined();
});
it.each([{}, { ...data(), failedSections: undefined }, { ...data(), failedSections: {} }, { ...data(), failedSections: ['unknown'] }, { ...data(), profile: null }, { ...data(), unsignedDocumentsCount: -1 }])('rejects malformed or old responses before claiming completion', async (response) => {
  vi.mocked(api.get).mockResolvedValue(response);
  await expect(fetchDashboard('2027-08-19')).rejects.toThrow();
});
it('preserves request failures without a database fallback', async () => {
  vi.mocked(api.get).mockRejectedValue(new Error('Unauthorized'));
  await expect(fetchDashboard('2027-08-19')).rejects.toThrow('Unauthorized'); expect(api.get).toHaveBeenCalledOnce();
});
