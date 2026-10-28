import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockOrder2 = vi.fn().mockResolvedValue({ data: [], error: null });
const mockOrder = vi.fn().mockReturnValue({ order: mockOrder2 });
const mockGte = vi.fn().mockReturnValue({ order: mockOrder });
const mockEq = vi.fn().mockReturnValue({
  single: vi.fn().mockResolvedValue({ data: null, error: null }),
  gte: mockGte,
  eq: vi.fn().mockReturnValue({
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
  }),
});
const mockSelect = vi.fn().mockReturnValue({ eq: mockEq, gte: mockGte });
const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
const supabase = { from: mockFrom } as any;

import { getAvailableShifts, getMyShiftSignups, getUserShiftIds } from '@/lib/queries/shifts';

beforeEach(() => {
  vi.clearAllMocks();
  mockFrom.mockReturnValue({ select: mockSelect });
  mockSelect.mockReturnValue({ eq: mockEq, gte: mockGte });
});

describe('getAvailableShifts', () => {
  it('queries shifts table with default date', async () => {
    await getAvailableShifts(supabase);
    expect(mockFrom).toHaveBeenCalledWith('shifts');
    expect(mockGte).toHaveBeenCalledWith('shift_date', expect.any(String));
  });

  it('queries shifts table with explicit dateFrom', async () => {
    await getAvailableShifts(supabase, '2026-08-01');
    expect(mockGte).toHaveBeenCalledWith('shift_date', '2026-08-01');
  });
});

describe('getMyShiftSignups', () => {
  it('queries shift_signups table for user with default date', async () => {
    await getMyShiftSignups(supabase, 'user-123');
    expect(mockFrom).toHaveBeenCalledWith('shift_signups');
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-123');
  });

  it('queries shift_signups table with explicit dateFrom', async () => {
    await getMyShiftSignups(supabase, 'user-123', '2026-08-01');
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-123');
  });
});

describe('getUserShiftIds', () => {
  it('queries shift_signups for user shift_id values', async () => {
    await getUserShiftIds(supabase, 'user-123');
    expect(mockFrom).toHaveBeenCalledWith('shift_signups');
    expect(mockSelect).toHaveBeenCalledWith('shift_id');
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-123');
  });
});
