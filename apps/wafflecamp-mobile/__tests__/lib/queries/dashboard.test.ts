import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: {
    captureException: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import { fetchDashboardData } from '@/lib/queries/dashboard';
import { logger } from '@/lib/logger';

/**
 * Creates a mock supabase client with configurable per-table results.
 */
function createMockSupabase(overrides: Record<string, { data: any; error: any }> = {}) {
  const defaults: Record<string, { data: any; error: any }> = {
    member_current_year: {
      data: {
        id: 'user-123',
        name: 'Test User',
        email: 'test@test.com',
        role: 'member',
        status: 'active',
        referral_code: 'REF',
        is_attending_this_year: true,
        profile_photo_path: null,
        playa_name: 'Testy',
        home_city: 'SF',
      },
      error: null,
    },
    profiles: {
      data: {
        id: 'user-123',
        name: 'Test User',
        email: 'test@test.com',
        role: 'member',
        status: 'active',
        referral_code: 'REF',
        profile_photo_path: null,
        playa_name: 'Testy',
        home_city: 'SF',
      },
      error: null,
    },
    member_camp_years: {
      data: {
        user_id: 'user-123',
        year: new Date().getFullYear(),
        attendance_response: 'attending',
      },
      error: null,
    },
    user_payment_status: {
      data: { amount_owed: 1000, amount_paid: 500, payment_status: 'partial' },
      error: null,
    },
    member_dues_status: {
      data: { has_paid_base_dues: true },
      error: null,
    },
    shelter_assignments: {
      data: { shelter: { id: 's1', name: 'Tent A', shelter_type: 'tent' } },
      error: null,
    },
    shift_signups: {
      data: [{ id: 'ss1', shift: { id: 'sh1', shift_date: '2026-08-25', start_time: '08:00', end_time: '11:00', shift_type: { name: 'Waffle' } } }],
      error: null,
    },
    documents: {
      data: [{ id: 'doc-1' }, { id: 'doc-2' }],
      error: null,
    },
    document_signatures: {
      data: [{ document_id: 'doc-1' }],
      error: null,
    },
    important_dates: {
      data: [{ id: 'd1', title: 'Build', date: '2026-08-20', description: 'Camp build', category: 'event' }],
      error: null,
    },
  };

  const results = { ...defaults, ...overrides };

  function makeChain(tableName: string): any {
    const result = results[tableName] || { data: null, error: null };

    // Use a proxy-based approach to avoid self-reference issues
    const chain: any = {};
    chain.select = vi.fn().mockReturnValue(chain);
    chain.eq = vi.fn().mockReturnValue(chain);
    chain.gte = vi.fn().mockReturnValue(chain);
    chain.not = vi.fn().mockReturnValue(chain);
    chain.order = vi.fn().mockReturnValue(chain);
    chain.limit = vi.fn().mockReturnValue(chain);
    chain.maybeSingle = vi.fn().mockResolvedValue(result);
    // Make the chain itself awaitable for queries that don't terminate in limit/maybeSingle
    // (e.g. documents and document_signatures, which await the .eq()/.not() chain directly).
    chain.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject);

    // For shift_signups which returns array (resolved from limit, no maybeSingle)
    if (tableName === 'shift_signups' || tableName === 'important_dates') {
      chain.limit = vi.fn().mockResolvedValue(result);
    }

    return chain;
  }

  return {
    from: vi.fn((tableName: string) => makeChain(tableName)),
  } as any;
}

describe('fetchDashboardData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queries all 8 tables in parallel', async () => {
    const supabase = createMockSupabase();
    await fetchDashboardData(supabase, 'user-123');

    const tables = supabase.from.mock.calls.map((c: any[]) => c[0]);
    expect(tables).toContain('member_current_year');
    expect(tables).toContain('user_payment_status');
    expect(tables).toContain('member_dues_status');
    expect(tables).toContain('shelter_assignments');
    expect(tables).toContain('shift_signups');
    expect(tables).toContain('documents');
    expect(tables).toContain('document_signatures');
    expect(tables).toContain('important_dates');
    expect(tables).toHaveLength(8);
  });

  it('returns all results when all queries succeed', async () => {
    const supabase = createMockSupabase();
    const result = await fetchDashboardData(supabase, 'user-123');

    expect(result.profileResult.data).toBeDefined();
    expect((result.profileResult.data as any)!.name).toBe('Test User');
    expect(result.failedSections.size).toBe(0);
  });

  it('falls back to base tables when member_current_year is missing from schema cache', async () => {
    const supabase = createMockSupabase({
      member_current_year: {
        data: null,
        error: {
          code: 'PGRST205',
          message: "Could not find the table 'public.member_current_year' in the schema cache",
        },
      },
    });

    const result = await fetchDashboardData(supabase, 'user-123');

    expect(result.profileResult.data).toMatchObject({
      id: 'user-123',
      name: 'Test User',
      is_attending_this_year: true,
      camp_year: new Date().getFullYear(),
    });
    const tables = supabase.from.mock.calls.map((c: any[]) => c[0]);
    expect(tables).toContain('profiles');
    expect(tables).toContain('member_camp_years');
    expect(logger.warn).toHaveBeenCalled();
  });

  it('throws when profile query errors', async () => {
    const supabase = createMockSupabase({
      member_current_year: { data: null, error: new Error('Profile query failed') },
    });

    await expect(fetchDashboardData(supabase, 'user-123')).rejects.toThrow();
    expect(logger.captureException).toHaveBeenCalled();
  });

  it('throws when profile data is null', async () => {
    const supabase = createMockSupabase({
      member_current_year: { data: null, error: null },
    });

    await expect(fetchDashboardData(supabase, 'user-123')).rejects.toThrow('Profile not found');
  });

  it('tracks failed payment section', async () => {
    const supabase = createMockSupabase({
      user_payment_status: { data: null, error: new Error('Payment error') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.has('payment')).toBe(true);
  });

  it('tracks failed dues section under payment', async () => {
    const supabase = createMockSupabase({
      member_dues_status: { data: null, error: new Error('Dues error') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.has('payment')).toBe(true);
  });

  it('tracks failed shelter section', async () => {
    const supabase = createMockSupabase({
      shelter_assignments: { data: null, error: new Error('Shelter error') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.has('shelter')).toBe(true);
  });

  it('tracks failed shifts section', async () => {
    const supabase = createMockSupabase({
      shift_signups: { data: null, error: new Error('Shifts error') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.has('shifts')).toBe(true);
  });

  it('tracks failed documents section', async () => {
    const supabase = createMockSupabase({
      documents: { data: null, error: new Error('Docs error') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.has('documents')).toBe(true);
  });

  it('tracks failed dates section', async () => {
    const supabase = createMockSupabase({
      important_dates: { data: null, error: new Error('Dates error') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.has('dates')).toBe(true);
  });

  it('handles multiple failed non-critical sections', async () => {
    const supabase = createMockSupabase({
      user_payment_status: { data: null, error: new Error('e1') },
      shelter_assignments: { data: null, error: new Error('e2') },
      shift_signups: { data: null, error: new Error('e3') },
      documents: { data: null, error: new Error('e4') },
      important_dates: { data: null, error: new Error('e5') },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.size).toBeGreaterThanOrEqual(4);
    expect(result.profileResult.data).toBeDefined();
  });

  it('returns empty data for sections with no results', async () => {
    const supabase = createMockSupabase({
      user_payment_status: { data: null, error: null },
      shelter_assignments: { data: null, error: null },
      shift_signups: { data: [], error: null },
      important_dates: { data: [], error: null },
    });

    const result = await fetchDashboardData(supabase, 'user-123');
    expect(result.failedSections.size).toBe(0);
  });
});
