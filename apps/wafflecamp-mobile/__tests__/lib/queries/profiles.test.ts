import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: {
    warn: vi.fn(),
    captureException: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

/* ------------------------------------------------------------------ */
/*  Hoisted mocks                                                      */
/* ------------------------------------------------------------------ */

const { supabaseMock } = vi.hoisted(() => {
  const chainMock: Record<string, any> = {};
  // Every chained method returns chainMock so calls can be chained arbitrarily
  for (const method of ['select', 'eq', 'in', 'ilike', 'or', 'order', 'range', 'gte', 'maybeSingle']) {
    chainMock[method] = vi.fn().mockReturnValue(chainMock);
  }
  // range is the terminal call — resolves to { data, error }
  chainMock.range.mockResolvedValue({ data: [], error: null });
  return {
    supabaseMock: {
      from: vi.fn().mockReturnValue(chainMock),
      _chain: chainMock,
    },
  };
});

import { getMyProfile, listDirectoryProfiles, updateMyProfile, upsertMyCampYear } from '@/lib/queries/profiles';

const missingRelationError = {
  code: 'PGRST205',
  message: "Could not find the table 'public.member_current_year' in the schema cache",
};

const missingRelationErrorPGRST200 = {
  code: 'PGRST200',
  message: "Could not find the 'member_current_year' relation in the schema cache",
};

const missingRelationError42P01 = {
  code: '42P01',
  message: 'relation "member_current_year" does not exist',
};

function createChain(methods: string[]) {
  const chain: Record<string, any> = {};
  for (const method of methods) {
    chain[method] = vi.fn().mockReturnValue(chain);
  }
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  // Reset chain returns
  for (const method of ['select', 'eq', 'in', 'ilike', 'or', 'order']) {
    supabaseMock._chain[method].mockReturnValue(supabaseMock._chain);
  }
  supabaseMock._chain.range.mockResolvedValue({ data: [], error: null });
  supabaseMock.from.mockReturnValue(supabaseMock._chain);
});

describe('listDirectoryProfiles', () => {
  it('queries member_current_year with role filter', async () => {
    await listDirectoryProfiles(supabaseMock as any, '', 50, 0);

    expect(supabaseMock.from).toHaveBeenCalledWith('member_current_year');
    expect(supabaseMock._chain.in).toHaveBeenCalledWith('role', ['member', 'admin']);
  });

  it('applies comingThisYear filter', async () => {
    await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { comingThisYear: true });

    expect(supabaseMock._chain.eq).toHaveBeenCalledWith('is_attending_this_year', true);
  });

  it('applies comingThisYear as the sole attending filter', async () => {
    await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { comingThisYear: true });

    expect(supabaseMock._chain.eq).toHaveBeenCalledWith('is_attending_this_year', true);
  });

  it('applies homeCity filter', async () => {
    await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { homeCity: 'San Francisco' });

    expect(supabaseMock._chain.ilike).toHaveBeenCalledWith('home_city', 'San Francisco');
  });

  it('applies shelterId filter by pre-fetching user IDs', async () => {
    // Mock the shelter_assignments query (now includes .limit())
    const shelterChain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'limit']) {
      shelterChain[method] = vi.fn().mockReturnValue(shelterChain);
    }
    // The limit call resolves the promise (terminal)
    shelterChain.limit.mockResolvedValue({
      data: [{ user_id: 'u1' }, { user_id: 'u2' }],
      error: null,
    });

    // First call to from('shelter_assignments'), second to from('member_current_year')
    supabaseMock.from
      .mockReturnValueOnce(shelterChain)
      .mockReturnValue(supabaseMock._chain);

    await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { shelterId: 'shelter-1' });

    expect(supabaseMock.from).toHaveBeenCalledWith('shelter_assignments');
    expect(shelterChain.eq).toHaveBeenCalledWith('shelter_id', 'shelter-1');
    expect(shelterChain.limit).toHaveBeenCalledWith(500);
    expect(supabaseMock._chain.in).toHaveBeenCalledWith('id', ['u1', 'u2']);
  });

  it('returns empty when shelterId matches no users', async () => {
    const shelterChain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'limit']) {
      shelterChain[method] = vi.fn().mockReturnValue(shelterChain);
    }
    shelterChain.limit.mockResolvedValue({ data: [], error: null });

    supabaseMock.from
      .mockReturnValueOnce(shelterChain)
      .mockReturnValue(supabaseMock._chain);

    const result = await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { shelterId: 'empty-shelter' });

    expect(result).toEqual({ data: [], error: null });
    // Should NOT have queried member_current_year at all
    expect(supabaseMock._chain.range).not.toHaveBeenCalled();
  });

  it('applies shiftId filter by resolving shift type then pre-fetching user IDs', async () => {
    // Step 1: shifts query to resolve shift_type_id -> shift instance IDs
    const shiftsChain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'limit']) {
      shiftsChain[method] = vi.fn().mockReturnValue(shiftsChain);
    }
    shiftsChain.limit.mockResolvedValue({
      data: [{ id: 'shift-instance-1' }, { id: 'shift-instance-2' }],
      error: null,
    });

    // Step 2: shift_signups query to get user_ids for those shift instances
    const signupsChain: Record<string, any> = {};
    for (const method of ['select', 'in', 'limit']) {
      signupsChain[method] = vi.fn().mockReturnValue(signupsChain);
    }
    signupsChain.limit.mockResolvedValue({
      data: [{ user_id: 'u3' }],
      error: null,
    });

    supabaseMock.from
      .mockReturnValueOnce(shiftsChain) // from('shifts')
      .mockReturnValueOnce(signupsChain) // from('shift_signups')
      .mockReturnValue(supabaseMock._chain); // from('member_current_year')

    await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { shiftId: 'shift-type-1' });

    expect(supabaseMock.from).toHaveBeenCalledWith('shifts');
    expect(shiftsChain.eq).toHaveBeenCalledWith('shift_type_id', 'shift-type-1');
    expect(supabaseMock.from).toHaveBeenCalledWith('shift_signups');
    expect(signupsChain.in).toHaveBeenCalledWith('shift_id', ['shift-instance-1', 'shift-instance-2']);
    expect(supabaseMock._chain.in).toHaveBeenCalledWith('id', ['u3']);
  });

  it('returns empty when shiftId matches no shift instances', async () => {
    // shifts query returns no instances for this type
    const shiftsChain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'limit']) {
      shiftsChain[method] = vi.fn().mockReturnValue(shiftsChain);
    }
    shiftsChain.limit.mockResolvedValue({ data: [], error: null });

    supabaseMock.from
      .mockReturnValueOnce(shiftsChain)
      .mockReturnValue(supabaseMock._chain);

    const result = await listDirectoryProfiles(supabaseMock as any, '', 50, 0, { shiftId: 'empty-shift-type' });

    expect(result).toEqual({ data: [], error: null });
  });

  it('applies search tokens as OR conditions', async () => {
    await listDirectoryProfiles(supabaseMock as any, 'alice bob', 50, 0);

    expect(supabaseMock._chain.or).toHaveBeenCalledWith(
      'name.ilike.%alice%,playa_name.ilike.%alice%,email.ilike.%alice%,name.ilike.%bob%,playa_name.ilike.%bob%,email.ilike.%bob%',
    );
  });

  it('combines all filters together', async () => {
    // Mock shelter pre-fetch (with limit)
    const shelterChain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'limit']) {
      shelterChain[method] = vi.fn().mockReturnValue(shelterChain);
    }
    shelterChain.limit.mockResolvedValue({
      data: [{ user_id: 'u1' }],
      error: null,
    });

    // Mock shift type -> shift instances query
    const shiftsChain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'limit']) {
      shiftsChain[method] = vi.fn().mockReturnValue(shiftsChain);
    }
    shiftsChain.limit.mockResolvedValue({
      data: [{ id: 'shift-inst-1' }],
      error: null,
    });

    // Mock shift_signups query
    const signupsChain: Record<string, any> = {};
    for (const method of ['select', 'in', 'limit']) {
      signupsChain[method] = vi.fn().mockReturnValue(signupsChain);
    }
    signupsChain.limit.mockResolvedValue({
      data: [{ user_id: 'u1' }],
      error: null,
    });

    supabaseMock.from
      .mockReturnValueOnce(shelterChain) // shelter_assignments
      .mockReturnValueOnce(shiftsChain) // shifts
      .mockReturnValueOnce(signupsChain) // shift_signups
      .mockReturnValue(supabaseMock._chain); // member_current_year

    await listDirectoryProfiles(supabaseMock as any, 'test', 50, 0, {
      comingThisYear: true,
      homeCity: 'NYC',
      shelterId: 's1',
      shiftId: 'sh1',
    });

    expect(supabaseMock._chain.eq).toHaveBeenCalledWith('is_attending_this_year', true);
    expect(supabaseMock._chain.ilike).toHaveBeenCalledWith('home_city', 'NYC');
    expect(supabaseMock._chain.in).toHaveBeenCalledWith('id', ['u1']);
    expect(supabaseMock._chain.or).toHaveBeenCalled();
  });

  it('falls back to profiles and member_camp_years when member_current_year is missing', async () => {
    const viewChain = createChain(['select', 'in', 'ilike', 'or', 'order', 'range']);
    viewChain.range.mockResolvedValue({ data: null, error: missingRelationError });

    const profilesChain = createChain(['select', 'in', 'ilike', 'or', 'order', 'range']);
    profilesChain.range.mockResolvedValue({
      data: [
        {
          id: 'u1',
          name: 'Alice',
          playa_name: 'Sparkle',
          email: 'alice@test.com',
          profile_photo_path: null,
          home_city: 'SF',
          role: 'member',
          status: 'active',
        },
      ],
      error: null,
    });

    const campYearChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({
        data: [{ user_id: 'u1', attendance_response: 'attending' }],
        error: null,
      }),
    };

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'member_current_year') return viewChain;
      if (table === 'profiles') return profilesChain;
      if (table === 'member_camp_years') return campYearChain;
      return supabaseMock._chain;
    });

    const result = await listDirectoryProfiles(supabaseMock as any, 'alice', 50, 0);

    expect(result).toEqual({
      data: [
        expect.objectContaining({
          id: 'u1',
          name: 'Alice',
          is_attending_this_year: true,
        }),
      ],
      error: null,
    });
    expect(supabaseMock.from).toHaveBeenCalledWith('profiles');
    expect(supabaseMock.from).toHaveBeenCalledWith('member_camp_years');
    expect(campYearChain.in).toHaveBeenCalledWith('user_id', ['u1']);
  });
});

describe('getMyProfile', () => {
  it('falls back to profiles and member_camp_years when member_current_year is missing', async () => {
    const viewChain = createChain(['select', 'eq', 'maybeSingle']);
    viewChain.maybeSingle.mockResolvedValue({ data: null, error: missingRelationError });

    const profilesChain = createChain(['select', 'eq', 'maybeSingle']);
    profilesChain.maybeSingle.mockResolvedValue({
      data: {
        id: 'user-1',
        name: 'Alice',
        role: 'member',
        status: 'active',
        referral_code: 'REF123',
      },
      error: null,
    });

    const campYearChain = createChain(['select', 'eq', 'maybeSingle']);
    campYearChain.maybeSingle.mockResolvedValue({
      data: {
        user_id: 'user-1',
        year: new Date().getFullYear(),
        attendance_response: 'attending',
        transport_mode: 'personal_vehicle',
      },
      error: null,
    });

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'member_current_year') return viewChain;
      if (table === 'profiles') return profilesChain;
      if (table === 'member_camp_years') return campYearChain;
      return supabaseMock._chain;
    });

    const result = await getMyProfile(supabaseMock as any, 'user-1');

    expect(result).toEqual({
      data: expect.objectContaining({
        id: 'user-1',
        name: 'Alice',
        referral_code: 'REF123',
        transport_mode: 'personal_vehicle',
        camp_year: new Date().getFullYear(),
        is_attending_this_year: true,
      }),
      error: null,
    });
    expect(supabaseMock.from).toHaveBeenCalledWith('profiles');
    expect(supabaseMock.from).toHaveBeenCalledWith('member_camp_years');
  });

  it.each([
    ['PGRST200', missingRelationErrorPGRST200],
    ['42P01', missingRelationError42P01],
  ])('falls back on %s error code', async (_label, error) => {
    const viewChain = createChain(['select', 'eq', 'maybeSingle']);
    viewChain.maybeSingle.mockResolvedValue({ data: null, error });

    const profilesChain = createChain(['select', 'eq', 'maybeSingle']);
    profilesChain.maybeSingle.mockResolvedValue({
      data: { id: 'user-1', name: 'Test', role: 'member', status: 'active' },
      error: null,
    });

    const campYearChain = createChain(['select', 'eq', 'maybeSingle']);
    campYearChain.maybeSingle.mockResolvedValue({ data: null, error: null });

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'member_current_year') return viewChain;
      if (table === 'profiles') return profilesChain;
      if (table === 'member_camp_years') return campYearChain;
      return supabaseMock._chain;
    });

    const result = await getMyProfile(supabaseMock as any, 'user-1');
    expect(result.data).toEqual(expect.objectContaining({ id: 'user-1', name: 'Test' }));
    expect(supabaseMock.from).toHaveBeenCalledWith('profiles');
  });

  it('does not fall back on 42P01 for unrelated tables', async () => {
    const unrelatedError = { code: '42P01', message: 'relation "other_table" does not exist' };
    const viewChain = createChain(['select', 'eq', 'maybeSingle']);
    viewChain.maybeSingle.mockResolvedValue({ data: null, error: unrelatedError });

    supabaseMock.from.mockReturnValue(viewChain);

    const result = await getMyProfile(supabaseMock as any, 'user-1');
    // Should NOT fall back — returns the error directly
    expect(result).toEqual({ data: null, error: unrelatedError });
  });

  it('falls back when error message mentions member_current_year with unknown code', async () => {
    const messageOnlyError = { code: 'UNKNOWN', message: 'member_current_year is not available' };
    const viewChain = createChain(['select', 'eq', 'maybeSingle']);
    viewChain.maybeSingle.mockResolvedValue({ data: null, error: messageOnlyError });

    const profilesChain = createChain(['select', 'eq', 'maybeSingle']);
    profilesChain.maybeSingle.mockResolvedValue({
      data: { id: 'user-1', name: 'Test', role: 'member', status: 'active' },
      error: null,
    });

    const campYearChain = createChain(['select', 'eq', 'maybeSingle']);
    campYearChain.maybeSingle.mockResolvedValue({ data: null, error: null });

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === 'member_current_year') return viewChain;
      if (table === 'profiles') return profilesChain;
      if (table === 'member_camp_years') return campYearChain;
      return supabaseMock._chain;
    });

    const result = await getMyProfile(supabaseMock as any, 'user-1');
    expect(result.data).toEqual(expect.objectContaining({ id: 'user-1' }));
    expect(supabaseMock.from).toHaveBeenCalledWith('profiles');
  });

  it('does not fall back on PGRST200 for unrelated relations', async () => {
    const unrelatedError = { code: 'PGRST200', message: "Could not find 'other_view' in schema cache" };
    const viewChain = createChain(['select', 'eq', 'maybeSingle']);
    viewChain.maybeSingle.mockResolvedValue({ data: null, error: unrelatedError });

    supabaseMock.from.mockReturnValue(viewChain);

    const result = await getMyProfile(supabaseMock as any, 'user-1');
    expect(result).toEqual({ data: null, error: unrelatedError });
  });
});

describe('updateMyProfile', () => {
  it('calls UPDATE when profile-scoped fields are present', async () => {
    const chain = createChain(['update', 'select', 'eq', 'maybeSingle']);
    chain.maybeSingle.mockResolvedValue({ data: { id: 'user-1', first_name: 'Alice' }, error: null });
    supabaseMock.from.mockReturnValue(chain);

    const result = await updateMyProfile(supabaseMock as any, 'user-1', { firstName: 'Alice' });

    expect(chain.update).toHaveBeenCalledWith({ first_name: 'Alice' });
    expect(result).toEqual({ data: { id: 'user-1', first_name: 'Alice' }, error: null });
  });

  it('falls back to SELECT when only camp-year fields are present', async () => {
    const chain = createChain(['select', 'eq', 'maybeSingle']);
    chain.maybeSingle.mockResolvedValue({ data: { id: 'user-1', first_name: 'Alice' }, error: null });
    supabaseMock.from.mockReturnValue(chain);

    // transportMode maps only to toCampYearRow — toDbRow returns {}
    const result = await updateMyProfile(supabaseMock as any, 'user-1', { transportMode: 'bus' });

    expect(chain.select).toHaveBeenCalled();
    expect(result).toEqual({ data: { id: 'user-1', first_name: 'Alice' }, error: null });
  });

  it('falls back to SELECT when data is empty', async () => {
    const chain = createChain(['select', 'eq', 'maybeSingle']);
    chain.maybeSingle.mockResolvedValue({ data: { id: 'user-1' }, error: null });
    supabaseMock.from.mockReturnValue(chain);

    const result = await updateMyProfile(supabaseMock as any, 'user-1', {});

    expect(chain.select).toHaveBeenCalled();
    expect(result).toEqual({ data: { id: 'user-1' }, error: null });
  });
});

describe('upsertMyCampYear', () => {
  it('upserts camp year data', async () => {
    const chain = createChain(['upsert']);
    chain.upsert.mockResolvedValue({ data: null, error: null });
    supabaseMock.from.mockReturnValue(chain);

    const result = await upsertMyCampYear(supabaseMock as any, 'user-1', 2026, { transportMode: 'personal_vehicle' });

    expect(chain.upsert).toHaveBeenCalledWith(
      { user_id: 'user-1', year: 2026, transport_mode: 'personal_vehicle' },
      { onConflict: 'user_id,year' }
    );
    expect(result).toEqual({ data: null, error: null });
  });

  it('returns immediately if no camp year fields', async () => {
    const chain = createChain(['upsert']);
    supabaseMock.from.mockReturnValue(chain);

    // firstName is a profile field, so it won't map to a camp year row
    const result = await upsertMyCampYear(supabaseMock as any, 'user-1', 2026, { firstName: 'Alice' });

    expect(chain.upsert).not.toHaveBeenCalled();
    expect(result).toEqual({ data: null, error: null });
  });

  it('coerces empty-string fields to null so Postgres enums reject nothing (WAFFLECAMP-MOBILE-31/32/33)', async () => {
    const chain = createChain(['upsert']);
    supabaseMock.from.mockReturnValue(chain);

    await upsertMyCampYear(supabaseMock as any, 'user-1', 2026, {
      transportMode: '',
      departureTransportMode: 'personal_vehicle',
      arrivalDate: '',
    });

    expect(supabaseMock.from).toHaveBeenCalledWith('member_camp_years');
    const payload = chain.upsert.mock.calls[0][0];
    // "" -> null avoids `invalid input value for enum transport_mode: ""`;
    // valid values still pass through unchanged.
    expect(payload.transport_mode).toBeNull();
    expect(payload.arrival_date).toBeNull();
    expect(payload.departure_transport_mode).toBe('personal_vehicle');
    expect(payload.user_id).toBe('user-1');
    expect(payload.year).toBe(2026);
  });
});
