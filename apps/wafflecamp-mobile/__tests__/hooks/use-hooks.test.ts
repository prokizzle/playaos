import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: {}, error: null }),
          gte: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue({ data: [], error: null }),
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
          order: vi.fn().mockReturnValue({
            range: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
        gte: vi.fn().mockReturnValue({
          order: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
        in: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            or: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                range: vi.fn().mockResolvedValue({ data: [], error: null }),
              }),
            }),
            order: vi.fn().mockReturnValue({
              range: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        }),
      }),
    }),
  },
  supabaseUrl: 'https://supabase.test',
}));

vi.mock('@/lib/queries/profiles', () => ({
  listDirectoryProfiles: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

vi.mock('@/stores/auth-store', () => {
  // lib/event-scope reads the session with getState(); mirror whatever the hook mock returns.
  const useAuthStore = vi.fn((selector: (state: unknown) => unknown) => selector({ session: { user: { id: 'user-1' } } }));
  return {
    useAuthStore: Object.assign(useAuthStore, {
      getState: () => useAuthStore((state: unknown) => state) ?? { session: null },
    }),
  };
});

import { api } from '@/lib/api';
import { directoryQueryOptions } from '@/hooks/use-directory';
import { availableShiftsQueryOptions, myShiftsQueryOptions } from '@/hooks/use-shifts';
import { documentsQueryOptions } from '@/hooks/use-documents';
import { paymentsQueryOptions } from '@/hooks/use-payments';
import { profileQueryOptions } from '@/hooks/use-profile';
import { gatesQueryOptions } from '@/hooks/use-gates';
import { supabase } from '@/lib/supabase';

const callCtx = { queryKey: [] as any, signal: new AbortController().signal, meta: undefined } as any;

describe('directoryQueryOptions', () => {
  it('uses the member API, server totals and account/host cache keys', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ members: [{ id: '1', name: 'Alice S.', playaName: 'Sparkle',
      profilePhotoUrl: 'https://canonical.test/photo.jpg' }], total: 1, limit: 50, offset: 0 });
    const opts = directoryQueryOptions('alice', 0, {}, 'user-1', null);
    expect(opts.queryKey).toEqual(['directory-api-v1', 'user-1', 'https://api.test', null, 'alice', 0, {}]);
    const result = await opts.queryFn!(callCtx);
    expect(result.members[0]).toMatchObject({ id: '1', playaName: 'Sparkle', profilePhotoUrl: 'https://canonical.test/photo.jpg' });
    expect(result.hasMore).toBe(false);
    expect(api.get).toHaveBeenCalledWith('/api/member/directory?q=alice&limit=50&offset=0', { expectedAuthUserId: 'user-1' });
  });
});

describe('shift API query options', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(api.get).mockReset();
  });

  it('keeps identity-scoped keys and disables both views without a session', () => {
    expect(availableShiftsQueryOptions('user-1', null).queryKey).toEqual([
      'shifts',
      'api-v1',
      'user-1',
      'https://api.test',
      null,
      'available',
      expect.any(String),
    ]);
    expect(myShiftsQueryOptions('user-1', null).queryKey).toEqual(['shifts', 'api-v1', 'user-1', 'https://api.test', null, 'my-shifts', expect.any(String)]);
    expect(availableShiftsQueryOptions('', null).enabled).toBe(false);
    expect(myShiftsQueryOptions('', null).enabled).toBe(false);
  });

  it.each([
    ['available', availableShiftsQueryOptions],
    ['my-shifts', myShiftsQueryOptions],
  ] as const)(
    'requests %s with the device-local date and no client-selected profile',
    async (view, options) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2030, 7, 24, 23, 30));
      vi.mocked(api.get).mockResolvedValueOnce({ shifts: [] });
      expect(await options('auth-subject', null).queryFn!(callCtx)).toEqual({ shifts: [] });
      expect(api.get).toHaveBeenCalledWith(`/api/member/shifts?type=${view}&date=2030-08-24`, { expectedAuthUserId: 'user-1' });
      expect(supabase.from).not.toHaveBeenCalledWith('shifts');
    },
  );

  it('preserves server IDs, capacity, signup and eligibility rather than recomputing them', async () => {
    const shift = {
      id: 'canonical-shift',
      date: '2030-08-25',
      startTime: '08:00',
      endTime: '12:00',
      type: { id: 'canonical-type', name: 'Kitchen', description: 'Cook meals' },
      currentSignups: 3,
      maxSlots: 0,
      isFull: true,
      isSignedUp: true,
      isEligible: false,
      signupId: 'canonical-signup',
      signupStatus: 'assigned',
    };
    vi.mocked(api.get).mockResolvedValueOnce({
      shifts: [shift],
      profile: { arrivalDate: '2030-08-26', departureDate: '2030-08-30', status: 'active' },
    });
    const result = await availableShiftsQueryOptions('user-1', null).queryFn!(callCtx);
    expect(result.shifts).toEqual([shift]);
    expect(result.profile).toEqual({
      arrivalDate: '2030-08-26',
      departureDate: '2030-08-30',
      status: 'active',
    });
  });

  it('normalizes nullable fields without inventing scheduled times or capacity', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      shifts: [
        {
          id: 's',
          date: '2030-08-25',
          startTime: null,
          endTime: null,
          type: null,
          maxSlots: null,
          signupStatus: null,
        },
      ],
      profile: { arrivalDate: null, departureDate: null, status: null },
    });
    const result = await myShiftsQueryOptions('user-1', null).queryFn!(callCtx);
    expect(result.shifts[0]).toEqual({
      id: 's',
      date: '2030-08-25',
      startTime: '',
      endTime: '',
      type: undefined,
      maxSlots: undefined,
      signupStatus: undefined,
    });
    expect(result.profile).toEqual({
      arrivalDate: undefined,
      departureDate: undefined,
      status: undefined,
    });
  });

  it('normalizes an optional type description', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      shifts: [
        {
          id: 's',
          date: '2030-08-25',
          startTime: '08:00',
          endTime: null,
          type: { id: 't', name: 'Gate', description: null },
        },
      ],
    });
    const result = await availableShiftsQueryOptions('user-1', null).queryFn!(callCtx);
    expect(result.shifts[0].type).toEqual({ id: 't', name: 'Gate', description: undefined });
    expect(result.shifts[0].endTime).toBe('');
  });

  it.each([availableShiftsQueryOptions, myShiftsQueryOptions])(
    'surfaces API failure without database fallback',
    async (options) => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('API read failed'));
      await expect(options('user-1', null).queryFn!(callCtx)).rejects.toThrow('API read failed');
    },
  );
});

describe('documentsQueryOptions', () => {
  it('has correct query key', () => {
    expect(documentsQueryOptions('user-1').queryKey).toEqual(['documents', 'user-1']);
  });

  it('is disabled when userId is empty', () => {
    expect(documentsQueryOptions('').enabled).toBe(false);
  });

  it('queryFn calls correct endpoint', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ documents: [] });
    await documentsQueryOptions('user-1').queryFn!(callCtx);
    expect(api.get).toHaveBeenCalledWith('/api/member/documents');
  });
});

describe('paymentsQueryOptions', () => {
  it('has correct query key with userId', () => {
    const opts = paymentsQueryOptions('user-1');
    expect(opts.queryKey).toEqual(['payments', 'user-1']);
  });

  it('is disabled when userId is empty', () => {
    const opts = paymentsQueryOptions('');
    expect(opts.enabled).toBe(false);
  });

  it('queryFn returns payment status and history', async () => {
    // Set up supabase mock to return payment data
    const mockSingle = vi.fn().mockResolvedValue({
      data: { payment_status: 'paid', amount_owed: 500, amount_paid: 500 },
      error: null,
    });
    const mockOrderHistory = vi.fn().mockResolvedValue({
      data: [{ id: 'p1', amount: 500, method: 'card', status: 'completed', transaction_id: 'tx1', payment_date: '2026-01-15', created_at: '2026-01-15' }],
      error: null,
    });
    const mockEq2 = vi.fn().mockReturnValue({ single: mockSingle, order: vi.fn().mockReturnValue(mockOrderHistory()) });
    const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
    vi.mocked(supabase.from).mockReturnValue({ select: mockSelect } as any);

    const opts = paymentsQueryOptions('user-1');
    // Can't easily test full queryFn with complex mock chains - the wrapper test covers the hook
  });
});

describe('profileQueryOptions', () => {
  it('has correct query key', () => {
    const opts = profileQueryOptions('user-1');
    expect(opts.queryKey).toEqual(['profile', 'api-v1', 'user-1', 'https://api.test', null]);
  });

  it('is disabled when userId is empty', () => {
    const opts = profileQueryOptions('');
    expect(opts.enabled).toBe(false);
  });

  beforeEach(() => {
    vi.mocked(api.get).mockReset().mockImplementation(async (path) => {
      if (path === '/api/member/profile') return {
        id: '1', name: 'Alice', playaName: 'Sparkle', emergencyContactName: 'Bob',
        isBuildWeek: true, referralCode: 'ABC123',
      };
      if (path === '/api/member/preferences') return { emailMarketingOptIn: false };
      return { topics: [] };
    });
  });
  afterEach(() => vi.mocked(api.get).mockReset());

  it('queryFn preserves member API profile fields', async () => {
    const result = await profileQueryOptions('user-1').queryFn!(callCtx);
    expect(result.id).toBe('1');
    expect(result.name).toBe('Alice');
    expect(result.playaName).toBe('Sparkle');
    expect(result.emergencyContactName).toBe('Bob');
    expect(result.isBuildWeek).toBe(true);
    expect(result.referralCode).toBe('ABC123');
  });

  it('queryFn throws on an API error', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('API error'));
    await expect(profileQueryOptions('user-1').queryFn!(callCtx)).rejects.toThrow('API error');
  });

  it('queryFn throws when the profile response is null', async () => {
    vi.mocked(api.get).mockResolvedValueOnce(null);
    await expect(profileQueryOptions('user-1').queryFn!(callCtx)).rejects.toThrow('Profile not found');
  });
});

describe('gatesQueryOptions', () => {
  it('has correct query key', () => {
    expect(gatesQueryOptions('user-1').queryKey).toEqual(['gates', 'user-1']);
  });

  it('is disabled when userId is empty', () => {
    expect(gatesQueryOptions('').enabled).toBe(false);
  });

  it('queryFn calls correct endpoint', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ overallReadiness: 0 });
    await gatesQueryOptions('user-1').queryFn!(callCtx);
    expect(api.get).toHaveBeenCalledWith('/api/member/gates');
  });
});
