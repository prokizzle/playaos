import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { fetchDirectory, fetchDirectoryMember } from '@/lib/services/directory-requests';
import {
  useDirectory, useInfiniteDirectory, useDirectoryMemberDetail, useMyShelter, useShiftTypes,
  directoryQueryOptions, directoryMemberDetailQueryOptions, myShelterQueryOptions, shiftTypesQueryOptions,
} from '@/hooks/use-directory';
import { useAuthStore } from '@/stores/auth-store';
import { createWrapper } from './test-utils';

const { supabaseMock } = vi.hoisted(() => {
  const chain = { select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
  return { supabaseMock: { from: vi.fn().mockReturnValue(chain), _chain: chain } };
});
vi.mock('@/lib/supabase', () => ({ supabase: supabaseMock, apiBaseUrl: 'https://api.test', supabaseUrl: 'https://legacy.test' }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
vi.mock('@/stores/auth-store', () => {
  // lib/event-scope reads the session with getState(); mirror whatever the hook mock returns.
  const useAuthStore = vi.fn();
  return {
    useAuthStore: Object.assign(useAuthStore, {
      getState: () => useAuthStore((state: unknown) => state) ?? { session: null },
    }),
  };
});

const ID = 'f4dbb9af-361a-419b-9401-93032c4cd668';
const member = { id: ID, name: 'Alice S.', playaName: 'Sparkle', homeCity: 'Oakland',
  profilePhotoUrl: 'https://canonical.test/photo.jpg', yearsAttended: [2023, 2026],
  directoryNameDisplay: 'both', isAttendingThisYear: true };
function page(members = [member], total = members.length, offset = 0) {
  return { members, total, offset, limit: 50 };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.get).mockReset().mockResolvedValue(page());
  vi.mocked(useAuthStore).mockImplementation((selector) => selector({ session: { user: { id: 'user-1' } } } as never));
});

describe('directory API reads', () => {
  it('encodes all filters, including legacy shift-type naming and the city wrapper', async () => {
    await fetchDirectory('Sparkle & friends', 50, { comingThisYear: false, homeCity: '%Oakland%', shelterId: ID, shiftId: ID }, null);
    const path = vi.mocked(api.get).mock.calls[0][0];
    const query = new URL(path, 'https://api.test').searchParams;
    expect(query.get('q')).toBe('Sparkle & friends');
    expect(query.get('offset')).toBe('50');
    expect(query.get('limit')).toBe('50');
    expect(query.get('comingThisYear')).toBe('false');
    expect(query.get('homeCity')).toBe('Oakland');
    expect(query.get('shelterId')).toBe(ID);
    expect(query.get('shiftTypeId')).toBe(ID);
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('normalizes nulls without changing the backend photo origin or retaining private fields', async () => {
    vi.mocked(api.get).mockResolvedValue({ ...page(), members: [{ ...member, email: 'private', phone: 'private',
      bio: null, homeCity: null, role: null, yearJoined: null, is747Alumni: null, isAttendingThisYear: null,
      showSocialsInDirectory: false, socialMedia: { instagram: 'hidden' } }] });
    const result = await fetchDirectory('', 0, {}, null);
    expect(result.members[0]).toMatchObject({ profilePhotoUrl: member.profilePhotoUrl, playaName: 'Sparkle', yearsAttended: [2023, 2026] });
    expect(result.members[0].homeCity).toBeUndefined();
    expect(result.members[0].socialMedia).toBeUndefined();
    expect(result.members[0]).not.toHaveProperty('email');
    expect(result.members[0]).not.toHaveProperty('phone');
  });

  it('retains explicitly shared socials, booleans and zero year values', async () => {
    vi.mocked(api.get).mockResolvedValue({ ...page(), members: [{ id: ID, name: null, playaName: null,
      profilePhotoUrl: null, directoryNameDisplay: null, yearJoined: 0, showSocialsInDirectory: true,
      socialMedia: { instagram: 'shared' }, is747Alumni: false, isAttendingThisYear: false }] });
    const result = await fetchDirectory('', 0, {}, null);
    expect(result.members[0]).toMatchObject({ yearJoined: 0, yearsAttended: [], is747Alumni: false,
      isAttendingThisYear: false, socialMedia: { instagram: 'shared' } });
    expect(result.members[0].profilePhotoUrl).toBeUndefined();
  });

  it('uses the server total rather than treating an exactly full final page as more data', async () => {
    const full = Array.from({ length: 50 }, () => member);
    vi.mocked(api.get).mockResolvedValue(page(full, 100, 50));
    expect(await fetchDirectory('', 50, {}, null)).toMatchObject({ hasMore: false, nextOffset: undefined });
    vi.mocked(api.get).mockResolvedValue(page(full, 101, 50));
    expect(await fetchDirectory('', 50, {}, null)).toMatchObject({ hasMore: true, nextOffset: 100 });
  });

  it('stops on an empty page even if a concurrent server count is larger', async () => {
    vi.mocked(api.get).mockResolvedValue(page([], 100, 50));
    expect(await fetchDirectory('', 50, {}, null)).toMatchObject({ hasMore: false });
  });

  it('requests safe details by exact profile ID and reports missing or mismatched IDs', async () => {
    expect(await fetchDirectoryMember(ID, null)).toMatchObject({ id: ID, bio: undefined });
    expect(await fetchDirectoryMember(ID.toUpperCase(), null)).toMatchObject({ id: ID });
    expect(api.get).toHaveBeenCalledWith(`/api/member/directory?id=${ID}&limit=1&offset=0`, { expectedAuthUserId: 'user-1' });
    vi.mocked(api.get).mockResolvedValue(page([]));
    await expect(fetchDirectoryMember(ID, null)).rejects.toThrow('Member not found');
    vi.mocked(api.get).mockResolvedValue(page([{ ...member, id: 'other' }]));
    await expect(fetchDirectoryMember(ID, null)).rejects.toThrow('Member not found');
  });

  it('propagates list and detail errors without direct DB fallback', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('Forbidden'));
    await expect(fetchDirectory('', 0, {}, null)).rejects.toThrow('Forbidden');
    await expect(fetchDirectoryMember(ID, null)).rejects.toThrow('Forbidden');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });

  it('scopes new keys by account and host and disables unauthenticated or invalid details', () => {
    const options = directoryQueryOptions('spark', 50, {}, 'user-1', null);
    expect(options.queryKey).toEqual(['directory-api-v1', 'user-1', 'https://api.test', null, 'spark', 50, {}]);
    expect(options.enabled).toBe(true);
    expect(directoryQueryOptions('', 0, {}, '', null).enabled).toBe(false);
    expect(directoryMemberDetailQueryOptions(ID, '', null).enabled).toBe(false);
    expect(directoryMemberDetailQueryOptions(ID, 'user-1', null).enabled).toBe(true);
    for (const id of ['', 'edit', 'profile', 'not-a-uuid']) expect(directoryMemberDetailQueryOptions(id, 'user-1', null).enabled).toBe(false);
    expect(queryKeys.directoryApi('other', 'https://api.test', null, 'spark', 50, {})).not.toEqual(options.queryKey);
    expect(queryKeys.directoryApi('user-1', 'https://other.test', null, 'spark', 50, {})).not.toEqual(options.queryKey);
    expect(queryKeys.directoryMemberApi('a', 'host1', null, ID)).not.toEqual(queryKeys.directoryMemberApi('b', 'host1', null, ID));
    expect(queryKeys.directoryInfiniteApi('a', 'host1', null, '', {})).not.toEqual(queryKeys.directoryInfiniteApi('a', 'host2', null, '', {}));
    expect(directoryQueryOptions('spark', 50, {}, 'user-1', 'event-a').queryKey).not.toEqual(options.queryKey);
    expect(queryKeys.directoryMemberApi('a', 'host1', 'event-a', ID)).not.toEqual(queryKeys.directoryMemberApi('a', 'host1', 'event-b', ID));
  });

  it('loads the list and details through the account-aware hook wrappers', async () => {
    const list = renderHook(() => useDirectory('spark'), { wrapper: createWrapper() });
    const detail = renderHook(() => useDirectoryMemberDetail(ID), { wrapper: createWrapper() });
    await waitFor(() => expect(list.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(detail.result.current.data?.id).toBe(ID));
  });

  it('loads the next infinite page only while the server total has remaining rows', async () => {
    const full = Array.from({ length: 50 }, () => member);
    vi.mocked(api.get).mockResolvedValueOnce(page(full, 51)).mockResolvedValueOnce(page([member], 51, 50));
    const { result } = renderHook(() => useInfiniteDirectory('spark', { comingThisYear: true }), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await result.current.fetchNextPage();
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
    expect(result.current.data?.pages).toHaveLength(2);
    expect(vi.mocked(api.get).mock.calls[1][0]).toContain('offset=50');
    expect(vi.mocked(api.get).mock.calls[0][0]).toContain('comingThisYear=true');
  });

  it('does not issue list/detail/infinite requests without a session or when disabled', () => {
    vi.mocked(useAuthStore).mockImplementation((selector) => selector({ session: null } as never));
    renderHook(() => useDirectory(''), { wrapper: createWrapper() });
    renderHook(() => useDirectoryMemberDetail(ID), { wrapper: createWrapper() });
    renderHook(() => useInfiniteDirectory(''), { wrapper: createWrapper() });
    expect(api.get).not.toHaveBeenCalled();
  });

  it('honors explicitly disabled infinite queries for signed-in callers', () => {
    renderHook(() => useInfiniteDirectory('', {}, false), { wrapper: createWrapper() });
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('directory options API', () => {
  const options = { myShelterId: 'shelter-1', shiftTypes: [{id:'type-1',name:'Kitchen'}] };
  it('uses a shared account/host scoped query for both filters', async () => {
    vi.mocked(api.get).mockResolvedValue(options);
    const shelter=myShelterQueryOptions('user-1');
    const shifts=shiftTypesQueryOptions('user-1');
    expect(shelter.queryKey).toEqual(shifts.queryKey);
    const data=await shelter.queryFn!({} as never);
    expect(shelter.select(data)).toBe('shelter-1');
    expect(shifts.select(data)).toEqual(options.shiftTypes);
    expect(api.get).toHaveBeenCalledWith('/api/member/directory/options');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });
  it('returns explicit absence and empty types',async()=>{
    vi.mocked(api.get).mockResolvedValue({myShelterId:null,shiftTypes:[]});
    const opts=myShelterQueryOptions('user-1');
    expect(opts.select(await opts.queryFn!({} as never))).toBeNull();
  });
  it('propagates API failures without legacy fallback',async()=>{
    vi.mocked(api.get).mockRejectedValue(new Error('failed'));
    await expect(myShelterQueryOptions('user-1').queryFn!({} as never)).rejects.toThrow('failed');
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });
  it('rejects malformed metadata and disables missing accounts',async()=>{
    vi.mocked(api.get).mockResolvedValue({});
    await expect(myShelterQueryOptions('user-1').queryFn!({} as never)).rejects.toThrow();
    expect(myShelterQueryOptions('').enabled).toBe(false);
    expect(shiftTypesQueryOptions('').enabled).toBe(false);
  });
  it('selects values through both live hooks',async()=>{
    vi.mocked(api.get).mockResolvedValue(options);
    const shelter=renderHook(useMyShelter,{wrapper:createWrapper()});
    const shifts=renderHook(useShiftTypes,{wrapper:createWrapper()});
    await waitFor(()=>expect(shelter.result.current.data).toBe('shelter-1'));
    await waitFor(()=>expect(shifts.result.current.data).toEqual(options.shiftTypes));
  });
});
