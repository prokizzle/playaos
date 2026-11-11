import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { hasCampYearFields } from '@/lib/services/profile-payload';
import {
  createProfileApiWrite,
  executeProfileApiWrite,
  PICK_EVENT_TO_SAVE_MESSAGE,
} from '@/lib/services/profile-requests';
import { PICK_EVENT_TO_SAVE_PATTERN } from '@/lib/server-message';
import { supabase } from '@/lib/supabase';
import type { MemberProfile } from '@/types/member';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: { auth: { getSession: vi.fn() } },
}));

// A year with several events and none picked: the host read the profile alone (playa-0i3qp.11.4.19).
const profileOnly: MemberProfile = {
  id: 'profile-1',
  profileYear: null,
  profileScope: 'profile',
  profileEventCandidates: [{ id: 'e-1', name: 'Burn A', startDate: null, endDate: null }],
  profileBackend: 'playaos',
  profileWriteVersion: 1,
  profileApiBaseUrl: 'https://api.test',
};
const expected = { expectedProfileId: 'profile-1', expectedBackend: 'playaos' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: 'auth-1' } } },
    error: null,
  } as never);
  vi.mocked(api.get).mockResolvedValue(profileOnly);
  vi.mocked(api.patch).mockResolvedValue({ success: true });
});

describe('profile-only write (playa-0i3qp.11.4.19)', () => {
  it('keeps the refusal text in step with the passthrough rule that shows it', () => {
    expect(PICK_EVENT_TO_SAVE_PATTERN.test(PICK_EVENT_TO_SAVE_MESSAGE)).toBe(true);
  });

  it('captures a profile-only write with no year or event', () => {
    const write = createProfileApiWrite('auth-1', profileOnly, { phone: '555', yearsAttended: [2024] });
    expect(write).toMatchObject({ year: null, scope: 'profile', patch: { phone: '555', yearsAttended: [2024] } });
    expect(write).not.toHaveProperty('eventId');
  });

  it('sends profile fields and history in one request with no year or event', async () => {
    await executeProfileApiWrite(createProfileApiWrite('auth-1', profileOnly, { phone: '555', yearsAttended: [2024] }));
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith(
      '/api/member/profile',
      { phone: '555', yearsAttended: [2024], ...expected },
      expect.objectContaining({ expectedAuthUserId: 'auth-1' }),
    );
  });

  it.each([
    ['travel', { transportMode: 'car' }],
    ['attendance', { attendanceResponse: 'attending' as const }],
    ['a cleared arrival date', { arrivalDate: '' }],
  ])('refuses %s before it is sent or queued, with a clear message', (_label, data) => {
    expect(() => createProfileApiWrite('auth-1', profileOnly, { phone: '555', ...data })).toThrow(
      PICK_EVENT_TO_SAVE_MESSAGE,
    );
  });

  it('does not dispatch a persisted profile-only write that carries camp fields', async () => {
    const write = { ...createProfileApiWrite('auth-1', profileOnly, { bio: 'x' }), patch: { isStrike: true } };
    await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it.each([{ year: 2030 }, { eventId: 'e-1' }])(
    'does not dispatch a persisted profile-only write with a camp scope: %j',
    async (change) => {
      const write = { ...createProfileApiWrite('auth-1', profileOnly, { bio: 'x' }), ...change };
      await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
      expect(api.patch).not.toHaveBeenCalled();
    },
  );

  it('replays offline after the year becomes single-event: the save still carries no year', async () => {
    const write = createProfileApiWrite('auth-1', profileOnly, { bio: 'hello' });
    vi.mocked(api.get).mockResolvedValue({ ...profileOnly, profileYear: 2030, profileScope: undefined });
    await executeProfileApiWrite(write);
    expect(api.patch).toHaveBeenCalledWith('/api/member/profile', { bio: 'hello', ...expected }, expect.anything());
  });

  it('refuses replay when the profile changed account target', async () => {
    const write = createProfileApiWrite('auth-1', profileOnly, { bio: 'hello' });
    vi.mocked(api.get).mockResolvedValue({ ...profileOnly, id: 'other' });
    await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('still refuses a null year on an annual read with no profile scope', () => {
    expect(() =>
      createProfileApiWrite('auth-1', { ...profileOnly, profileScope: undefined }, { bio: 'x' }),
    ).toThrow('Refresh');
  });

  it('keeps annual writes unchanged: camp fields allowed, captured year sent', async () => {
    const annual = { ...profileOnly, profileYear: 2030, profileScope: undefined, profileEventCandidates: undefined };
    vi.mocked(api.get).mockResolvedValue(annual);
    const write = createProfileApiWrite('auth-1', annual, { transportMode: 'car' });
    expect(write).not.toHaveProperty('scope');
    await executeProfileApiWrite(write);
    expect(api.patch).toHaveBeenCalledWith(
      '/api/member/profile',
      { transportMode: 'car', year: 2030, ...expected },
      expect.anything(),
    );
  });
});

// The host route decides what is a camp write; the mobile guard must cover every key it lists.
const HOST_ROUTE = resolve(__dirname, '../../../../wafflecamp/src/app/api/member/profile/route.ts');

function hostCampYearKeys(): string[] {
  const source = readFileSync(HOST_ROUTE, 'utf8');
  const body = source.match(/const campYear = \{([\s\S]*?)\n\s*\};/)?.[1];
  if (!body) throw new Error(`no campYear object in ${HOST_ROUTE}`);
  return [...body.matchAll(/^\s*(\w+):/gm)].map((match) => match[1] as string);
}

describe('profile-only guard covers the host camp-year keys (#2455 review)', () => {
  it('reads a non-trivial host list', () => {
    expect(hostCampYearKeys()).toEqual(expect.arrayContaining(['arrivalTime', 'departureTime', 'transportMode']));
  });

  it.each(hostCampYearKeys())('treats host camp-year key %s as a camp field', (key) => {
    expect(hasCampYearFields({ [key]: null })).toBe(true);
  });

  it.each([
    ['arrivalTime', '14:00'],
    ['arrivalTime', null],
    ['departureTime', '09:30'],
    ['departureTime', null],
  ])('does not dispatch a persisted profile-only write carrying %s = %j', async (key, value) => {
    const write = { ...createProfileApiWrite('auth-1', profileOnly, { bio: 'x' }), patch: { bio: 'x', [key]: value } };
    await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('a persisted patch cannot embed a scope selector (#2455 review)', () => {
  it.each([
    ['year', 2030],
    ['eventId', 'e-1'],
  ])('does not dispatch a profile-only write whose patch carries %s', async (key, value) => {
    const write = { ...createProfileApiWrite('auth-1', profileOnly, { bio: 'x' }), patch: { bio: 'x', [key]: value } };
    await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('does not dispatch an annual write whose patch carries another event', async () => {
    const annual = { ...profileOnly, profileYear: 2030, profileScope: undefined, profileEventCandidates: undefined };
    const write = { ...createProfileApiWrite('auth-1', annual, { bio: 'x' }), patch: { bio: 'x', eventId: 'e-1' } };
    await expect(executeProfileApiWrite(write)).rejects.toThrow('target changed');
    expect(api.patch).not.toHaveBeenCalled();
  });
});
