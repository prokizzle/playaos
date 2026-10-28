import type { SupabaseClient } from '@supabase/supabase-js';
import { campYear as getCurrentCampYear } from '@/lib/camp-year';
import { logger } from '@/lib/logger';
import type { MemberProfile } from '@/types/member';

const MEMBER_CURRENT_YEAR_RELATION = 'member_current_year';
const ATTENDING_RESPONSE = 'attending';
const DIRECTORY_PROFILE_BASE_FIELDS =
  'id, name, playa_name, email, profile_photo_path, home_city, role, status';

export const PROFILE_FIELDS = {
  summary: 'id, name, first_name, last_name, email, role, status',
  // is_attending_this_year is a computed column in the member_current_year view (not a profiles column)
  forDirectory:
    'id, name, playa_name, email, profile_photo_path, home_city, is_attending_this_year, role, status',
  full: '*',
} as const;

export function getProfileById(
  supabase: SupabaseClient,
  id: string,
  fields: string = PROFILE_FIELDS.summary,
) {
  return supabase.from('profiles').select(fields).eq('id', id).maybeSingle();
}

export function getProfileRole(supabase: SupabaseClient, userId: string) {
  return supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
}

function isMissingMemberCurrentYearError(error: unknown) {
  if (!error || typeof error !== 'object') return false;

  const maybeError = error as { code?: string; message?: string };
  const code = maybeError.code ?? '';
  const message = maybeError.message ?? '';
  // PostgREST schema-cache miss — verify message mentions our relation
  if (code === 'PGRST200' || code === 'PGRST205') {
    return message.includes(MEMBER_CURRENT_YEAR_RELATION);
  }
  // PostgreSQL "relation does not exist" — only match our view
  if (code === '42P01') {
    return message.includes(MEMBER_CURRENT_YEAR_RELATION);
  }
  // Fallback: check message text regardless of code
  return message.includes(MEMBER_CURRENT_YEAR_RELATION);
}

function computeIsAttendingThisYear(campYearRow: Record<string, unknown> | null): boolean | null {
  const attendanceResponse = campYearRow?.attendance_response as string | null | undefined;

  if (attendanceResponse == null) {
    return null;
  }

  return attendanceResponse === ATTENDING_RESPONSE;
}

function mergeMemberCurrentYearRow(
  profile: Record<string, unknown>,
  campYear: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!campYear) {
    return {
      ...profile,
      camp_year: null,
      is_attending_this_year: null,
    };
  }

  const {
    id: _campYearId,
    user_id: _campYearUserId,
    year,
    created_at: _campYearCreatedAt,
    updated_at: _campYearUpdatedAt,
    ...campYearFields
  } = campYear;

  return {
    ...profile,
    ...campYearFields,
    camp_year: year ?? null,
    is_attending_this_year: computeIsAttendingThisYear(campYear),
  };
}

async function getMemberCurrentYearFallback(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ data: Record<string, unknown> | null; error: any }> {
  const year = getCurrentCampYear();
  const [profileResult, campYearResult] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('member_camp_years')
      .select('*')
      .eq('user_id', userId)
      .eq('year', year)
      .maybeSingle(),
  ]);

  if (profileResult.error) return { data: null, error: profileResult.error };
  if (campYearResult.error) return { data: null, error: campYearResult.error };
  if (!profileResult.data) return { data: null, error: null };

  return {
    data: mergeMemberCurrentYearRow(
      profileResult.data as Record<string, unknown>,
      (campYearResult.data as Record<string, unknown> | null) ?? null,
    ),
    error: null,
  };
}

/**
 * Try the `member_current_year` view first; fall back to base tables if the view is missing.
 * Note: the fallback always returns a full row (ignoring `fields`) because it must compute
 * `is_attending_this_year` from base tables. Consumers should not rely on the response
 * containing only the requested columns.
 */
async function getMemberCurrentYearWithFallback(
  supabase: SupabaseClient,
  userId: string,
  fields: string,
) {
  const result = await supabase
    .from(MEMBER_CURRENT_YEAR_RELATION)
    .select(fields)
    .eq('id', userId)
    .maybeSingle();

  if (!isMissingMemberCurrentYearError(result.error)) {
    return result;
  }

  logger.warn(
    'member_current_year view missing; falling back to base tables (requested fields ignored)',
    {
      requestedFields: fields,
    },
  );
  return getMemberCurrentYearFallback(supabase, userId);
}

/** Own profile — queries member_current_year view which joins profiles + member_camp_years for current year. */
export function getMyProfile(supabase: SupabaseClient, userId: string) {
  return getMemberCurrentYearWithFallback(supabase, userId, '*');
}

/** Any member's profile with current-year data — queries member_current_year view. */
export function getMemberCurrentYear(
  supabase: SupabaseClient,
  userId: string,
  fields: string = '*',
) {
  return getMemberCurrentYearWithFallback(supabase, userId, fields);
}

function buildSearchTokens(search: string) {
  return search
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.,()\\%_]/g, ''))
    .filter(Boolean);
}

function applyDirectorySearch<T extends { or: (filters: string) => T }>(query: T, search: string) {
  const tokens = buildSearchTokens(search);
  if (tokens.length === 0) return query;

  const orConditions = tokens.flatMap((token) => [
    `name.ilike.%${token}%`,
    `playa_name.ilike.%${token}%`,
    `email.ilike.%${token}%`,
  ]);
  return query.or(orConditions.join(','));
}

function flattenDirectoryProfile(
  profile: Record<string, unknown>,
  campYear: Record<string, unknown> | null,
) {
  return {
    ...profile,
    is_attending_this_year: campYear ? computeIsAttendingThisYear(campYear) : null,
  };
}

function intersectUserIds(...filters: Array<string[] | null>) {
  const activeFilters = filters.filter((value): value is string[] => value !== null);
  if (activeFilters.length === 0) return null;

  let intersection = new Set(activeFilters[0]);
  for (const ids of activeFilters.slice(1)) {
    const next = new Set(ids);
    intersection = new Set([...intersection].filter((id) => next.has(id)));
  }

  return [...intersection];
}

async function listDirectoryProfilesFallback(
  supabase: SupabaseClient,
  search: string,
  limit: number,
  offset: number,
  filters: DirectoryFilters,
  shelterUserIds: string[] | null,
  shiftUserIds: string[] | null,
) {
  const year = getCurrentCampYear();
  let attendingUserIds: string[] | null = null;

  if (filters.comingThisYear) {
    // Paginate to collect all attending user IDs (PostgREST default limit is 1000)
    const PAGE_SIZE = 1000;
    const allIds: string[] = [];
    let page = 0;
    let hasMore = true;
    while (hasMore) {
      const { data, error } = await supabase
        .from('member_camp_years')
        .select('user_id')
        .eq('year', year)
        .eq('attendance_response', ATTENDING_RESPONSE)
        .order('user_id')
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      if (error) return { data: null, error };
      const ids = (data || []).map((row: { user_id: string }) => row.user_id);
      allIds.push(...ids);
      hasMore = ids.length === PAGE_SIZE;
      page++;
    }
    attendingUserIds = allIds;
  }

  const filteredUserIds = intersectUserIds(shelterUserIds, shiftUserIds, attendingUserIds);
  if (filteredUserIds !== null && filteredUserIds.length === 0) {
    return { data: [], error: null };
  }

  let query = supabase
    .from('profiles')
    .select(DIRECTORY_PROFILE_BASE_FIELDS)
    .in('role', ['member', 'admin']);

  if (filters.homeCity) {
    query = query.ilike('home_city', filters.homeCity);
  }

  if (filteredUserIds !== null) {
    query = query.in('id', filteredUserIds);
  }

  query = applyDirectorySearch(query, search);

  const profileResult = await query
    .order('name')
    .order('id')
    .range(offset, offset + limit - 1);
  if (profileResult.error || !profileResult.data) return profileResult;
  if (profileResult.data.length === 0) return { data: [], error: null };

  const profileIds = profileResult.data.map((profile: { id: string }) => profile.id);
  const campYearResult = await supabase
    .from('member_camp_years')
    .select('user_id, attendance_response')
    .eq('year', year)
    .in('user_id', profileIds);
  if (campYearResult.error) return { data: null, error: campYearResult.error };

  const campYearByUserId = new Map(
    (campYearResult.data || []).map((row: { user_id: string; attendance_response?: string }) => [
      row.user_id,
      row,
    ]),
  );

  return {
    data: profileResult.data.map((profile) =>
      flattenDirectoryProfile(
        profile as Record<string, unknown>,
        (campYearByUserId.get(profile.id) as Record<string, unknown> | null | undefined) ?? null,
      ),
    ),
    error: null,
  };
}

/** Map camelCase MemberProfile keys to snake_case profiles table columns (non-year-scoped fields only). */
function toDbRow(data: Partial<MemberProfile>): Record<string, unknown> {
  const map: Record<string, string> = {
    firstName: 'first_name',
    lastName: 'last_name',
    playaName: 'playa_name',
    phone: 'phone',
    bio: 'bio',
    birthday: 'birthday',
    homeCity: 'home_city',
    emergencyContactName: 'emergency_contact_name',
    emergencyContactPhone: 'emergency_contact_phone',
    emergencyContactRelationship: 'emergency_contact_relationship',
    directoryNameDisplay: 'directory_name_display',
    dietaryRestrictions: 'dietary_restrictions',
    hasEpipen: 'has_epipen',
    tshirtSize: 'tshirt_size',
    selectedDuesTier: 'selected_dues_tier',
    socialMedia: 'social_media',
    showSocialsInDirectory: 'show_socials_in_directory',
    emailMarketingOptIn: 'email_marketing_opt_in',
    marketingOptInAt: 'marketing_opt_in_at',
    marketingOptOutAt: 'marketing_opt_out_at',
  };

  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const col = map[key];
    if (col) row[col] = value;
  }
  return row;
}

/** Sync selected camp years into member_camp_years. Inserts new, deletes removed. */
export async function syncMemberCampYears(
  supabase: SupabaseClient,
  userId: string,
  selectedYears: number[],
) {
  const { data: existing } = await supabase
    .from('member_camp_years')
    .select('year')
    .eq('user_id', userId);

  const existingYears = new Set((existing ?? []).map((r: { year: number }) => r.year));
  const targetYears = new Set(selectedYears);

  const toAdd = [...targetYears].filter((y) => !existingYears.has(y));
  const toRemove = [...existingYears].filter((y) => !targetYears.has(y));

  const writes = [
    ...toAdd.map((year) => supabase.from('member_camp_years').insert({ user_id: userId, year })),
    ...toRemove.map((year) =>
      supabase.from('member_camp_years').delete().eq('user_id', userId).eq('year', year),
    ),
  ];

  if (writes.length > 0) await Promise.all(writes);
}

/** Map camelCase MemberProfile keys to snake_case member_camp_years columns. */

/** Map camelCase MemberProfile keys to snake_case member_camp_years columns. */
function toCampYearRow(data: Partial<MemberProfile>): Record<string, unknown> {
  const map: Record<string, string> = {
    arrivalDate: 'arrival_date',
    departureDate: 'departure_date',
    isBuildWeek: 'is_build_week',
    buildArrivalDate: 'build_arrival_date',
    isStrike: 'is_strike',
    transportMode: 'transport_mode',
    departureTransportMode: 'departure_transport_mode',
    burnerBusArrivalDate: 'burner_bus_arrival_date',
    burnerBusArrivalTime: 'burner_bus_arrival_time',
    burnerBusDepartureDate: 'burner_bus_departure_date',
    burnerBusDepartureTime: 'burner_bus_departure_time',
    burnerAirArrivalDate: 'burner_air_arrival_date',
    burnerAirArrivalTime: 'burner_air_arrival_time',
    burnerAirDepartureDate: 'burner_air_departure_date',
    burnerAirDepartureTime: 'burner_air_departure_time',
    privatePlaneArrivalDate: 'private_plane_arrival_date',
    privatePlaneArrivalTime: 'private_plane_arrival_time',
    privatePlaneDepartureDate: 'private_plane_departure_date',
    privatePlaneDepartureTime: 'private_plane_departure_time',
    containerService: 'container_service',
    containerItemCount: 'container_item_count',
    containerShippingNotes: 'container_shipping_notes',
    wantsBikeRental: 'wants_bike_rental',
    bikeTypePreference: 'bike_type_preference',
    cookOrCleanPreference: 'cook_or_clean_preference',
    ticketConfirmationNumber: 'ticket_confirmation_number',
    hasWillCallTicket: 'has_will_call_ticket',
    attendanceResponse: 'attendance_response',
  };

  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const col = map[key];
    // Coerce empty strings to null: a cleared field must not write "" into a
    // Postgres enum column (e.g. transport_mode / departure_transport_mode),
    // which rejects "" with "invalid input value for enum". "" means "unset"
    // for every column here (enums, dates, times, notes), so null is correct.
    if (col) row[col] = value === '' ? null : value;
  }
  return row;
}

export function updateMyProfile(
  supabase: SupabaseClient,
  userId: string,
  data: Partial<MemberProfile>,
) {
  const row = toDbRow(data);
  if (Object.keys(row).length === 0) {
    // No profile-scoped fields in this update — return the current profile unchanged.
    // This happens when callers pass only camp-year fields (transport, attendance, etc.).
    return supabase.from('profiles').select(PROFILE_FIELDS.full).eq('id', userId).maybeSingle();
  }
  return supabase
    .from('profiles')
    .update(row)
    .eq('id', userId)
    .select(PROFILE_FIELDS.full)
    .maybeSingle();
}

/**
 * Upsert year-scoped travel/ticket/preference data into member_camp_years.
 * Returns immediately if data contains no camp-year fields.
 */
export function upsertMyCampYear(
  supabase: SupabaseClient,
  userId: string,
  year: number,
  data: Partial<MemberProfile>,
) {
  const row = toCampYearRow(data);
  if (Object.keys(row).length === 0) return Promise.resolve({ data: null, error: null });
  return supabase
    .from('member_camp_years')
    .upsert({ user_id: userId, year, ...row }, { onConflict: 'user_id,year' });
}

export interface DirectoryFilters {
  comingThisYear?: boolean;
  homeCity?: string;
  shelterId?: string;
  shiftId?: string;
}

export async function listDirectoryProfiles(
  supabase: SupabaseClient,
  search: string,
  limit: number = 50,
  offset: number = 0,
  filters: DirectoryFilters = {},
) {
  // Pre-fetch IDs for relationship-based filters (shelter, shift) since Supabase
  // JS client doesn't support sub-selects in .in()
  let shelterUserIds: string[] | null = null;
  let shiftUserIds: string[] | null = null;

  const [shelterResult, shiftResult] = await Promise.all([
    filters.shelterId
      ? supabase
          .from('shelter_assignments')
          .select('user_id')
          .eq('shelter_id', filters.shelterId)
          .limit(500)
      : Promise.resolve(null),
    filters.shiftId
      ? (async () => {
          // UI passes a shift_type_id; shift_signups.shift_id references shifts.id (instances).
          // First resolve shift instances for this type, then find signed-up users.
          const { data: shiftRows, error: shiftErr } = await supabase
            .from('shifts')
            .select('id')
            .eq('shift_type_id', filters.shiftId!)
            .limit(500);
          if (shiftErr) return { data: null, error: shiftErr };
          const shiftIds = (shiftRows || []).map((r: { id: string }) => r.id);
          if (shiftIds.length === 0) return { data: [], error: null };
          return supabase
            .from('shift_signups')
            .select('user_id')
            .in('shift_id', shiftIds)
            .limit(500);
        })()
      : Promise.resolve(null),
  ]);

  if (shelterResult) {
    const { data, error } = shelterResult;
    if (error) return { data: null, error };
    shelterUserIds = (data || []).map((r: { user_id: string }) => r.user_id);
  }

  if (shiftResult) {
    const { data, error } = shiftResult;
    if (error) return { data: null, error };
    shiftUserIds = (data || []).map((r: { user_id: string }) => r.user_id);
  }

  // member_current_year view joins profiles + member_camp_years; is_attending_this_year is computed there
  let query = supabase
    .from(MEMBER_CURRENT_YEAR_RELATION)
    .select(PROFILE_FIELDS.forDirectory)
    .in('role', ['member', 'admin']);

  if (filters.comingThisYear) {
    query = query.eq('is_attending_this_year', true);
  }

  if (filters.homeCity) {
    query = query.ilike('home_city', filters.homeCity);
  }

  if (shelterUserIds !== null) {
    // If no users in shelter, return empty to avoid .in() with empty array
    if (shelterUserIds.length === 0) return { data: [], error: null };
    query = query.in('id', shelterUserIds);
  }

  if (shiftUserIds !== null) {
    if (shiftUserIds.length === 0) return { data: [], error: null };
    query = query.in('id', shiftUserIds);
  }

  query = applyDirectorySearch(query, search);

  const result = await query
    .order('name')
    .order('id')
    .range(offset, offset + limit - 1);
  if (!isMissingMemberCurrentYearError(result.error)) {
    return result;
  }

  logger.warn('member_current_year view missing for directory query; falling back to base tables');
  return listDirectoryProfilesFallback(
    supabase,
    search,
    limit,
    offset,
    filters,
    shelterUserIds,
    shiftUserIds,
  );
}
