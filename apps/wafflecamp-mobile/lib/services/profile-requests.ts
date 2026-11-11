import { api } from '@/lib/api';
import { runEventScoped, withEventId } from '@/lib/event-scope';
import { OfflineReplayContextError } from '@/lib/offline/mutation-context';
import {
  hasCampYearFields,
  hasScopeSelectors,
  toProfilePatch,
} from '@/lib/services/profile-payload';
import { apiBaseUrl, supabase } from '@/lib/supabase';
import type { MemberProfile } from '@/types/member';

export interface ProfileApiWrite {
  authUserId: string;
  profileId: string;
  backend: 'legacy' | 'playaos';
  apiBaseUrl: string;
  /**
   * The annual target. Null on an event-scoped write with no participation in that event, and on a
   * profile-only write.
   */
  year: number | null;
  /**
   * `profile`: read with no annual answer (a year with several events, none picked). The write
   * carries profile fields and `yearsAttended` only, with no year or event (playa-0i3qp.11.4.19).
   */
  scope?: 'profile';
  /**
   * The event the profile was read for (ADR-132, playa-0i3qp.11.4.7). Replay sends it, not
   * today's pick. Absent on an unscoped read and on entries from before events.
   */
  eventId?: string;
  patch: Record<string, unknown>;
}

/**
 * The member's profile for `eventId` (null: unscoped), with the event pinned. A response for another
 * event (an older host answers annually, with no `profileEventId`) is refused rather than cached
 * under the event it was requested for.
 */
export async function fetchProfile(eventId: string | null): Promise<MemberProfile> {
  const profile = await runEventScoped(
    ({ eventId: sent, options }) =>
      api.get<MemberProfile>(withEventId('/api/member/profile', sent), options),
    { kind: 'pinned', eventId },
  );
  if ((profile?.profileEventId ?? null) !== eventId) {
    throw new Error('Profile does not match the event it was read for.');
  }
  return profile;
}

/** Shown when a profile-only write carries travel or attendance fields. */
export const PICK_EVENT_TO_SAVE_MESSAGE =
  'Pick an event to save travel and attendance details. Your other profile details can be saved now.';

/** A captured year, or null only when the write is pinned to an event or is profile-only. */
function isWriteYear(
  year: number | null | undefined,
  eventId: string | undefined,
  scope: 'profile' | undefined,
): boolean {
  if (scope === 'profile') return year === null && eventId === undefined;
  return Number.isInteger(year) || (year === null && eventId !== undefined);
}

export function createProfileApiWrite(
  authUserId: string,
  profile: MemberProfile,
  data: Partial<MemberProfile>,
): ProfileApiWrite {
  const eventId = profile.profileEventId ?? undefined;
  const scope = profile.profileScope === 'profile' ? ('profile' as const) : undefined;
  if (
    !profile.id ||
    profile.profileApiBaseUrl !== apiBaseUrl ||
    profile.profileWriteVersion !== 1 ||
    !isWriteYear(profile.profileYear, eventId, scope) ||
    (profile.profileBackend !== 'legacy' && profile.profileBackend !== 'playaos')
  ) {
    throw new Error('Refresh your profile while online before saving.');
  }
  const year = profile.profileYear;
  if (year === undefined) throw new Error('Profile year is missing');
  const patch = toProfilePatch(data);
  // Refused before it is sent or queued: the host would answer 409 EVENT_REQUIRED.
  if (scope === 'profile' && hasCampYearFields(patch)) throw new Error(PICK_EVENT_TO_SAVE_MESSAGE);
  return {
    authUserId,
    profileId: profile.id,
    backend: profile.profileBackend,
    apiBaseUrl,
    year,
    ...(eventId === undefined ? {} : { eventId }),
    ...(scope === undefined ? {} : { scope }),
    patch,
  };
}

/** Same guarded write for online saves and versioned offline replay. */
export async function executeProfileApiWrite(
  write: ProfileApiWrite,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  if (
    !write.authUserId ||
    !write.profileId ||
    write.apiBaseUrl !== apiBaseUrl ||
    !isWriteYear(write.year, write.eventId, write.scope) ||
    (write.backend !== 'legacy' && write.backend !== 'playaos') ||
    (write.scope === 'profile' && hasCampYearFields(write.patch)) ||
    // The patch is spread into the request body, so an embedded selector would retarget the save.
    hasScopeSelectors(write.patch)
  ) {
    throw new OfflineReplayContextError(
      'Profile save target changed. Your pending edit has been retained.',
    );
  }
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || session?.user.id !== write.authUserId) {
    throw new OfflineReplayContextError(
      'Sign in to the account that created this profile edit before retrying.',
    );
  }
  if (!isCurrent()) throw new Error('Profile replay was cancelled.');
  const current = await fetchProfile(write.eventId ?? null);
  if (
    current.id !== write.profileId ||
    current.profileBackend !== write.backend ||
    current.profileWriteVersion !== 1 ||
    (current.profileEventId ?? undefined) !== write.eventId
  ) {
    throw new OfflineReplayContextError(
      'Profile save target changed. Your pending edit has been retained.',
    );
  }
  if (!isCurrent()) throw new Error('Profile replay was cancelled.');
  // The server verifies these expectations again, closing a transition after preflight.
  const expected = { expectedProfileId: write.profileId, expectedBackend: write.backend };
  const { yearsAttended, ...scoped } = write.patch;
  // Attendance history is annual: an event-scoped save that carries it is refused whole (400), so
  // it goes in its own request with no year or event. Both requests set values, so a replay after
  // only the first landed repeats it harmlessly.
  const splitsHistory = write.eventId !== undefined && yearsAttended !== undefined;
  const patch = splitsHistory ? scoped : write.patch;
  // Each request rechecks the replay generation and the account before dispatch and on retry, so a
  // queue cleared while the first is in flight (sign-out, account change) never starts the second.
  const options = { expectedAuthUserId: write.authUserId, isCurrent };
  if (!splitsHistory || Object.keys(patch).length > 0) {
    // Captured year deliberately wins over the current active year on delayed replay.
    await api.patch(
      '/api/member/profile',
      {
        ...patch,
        ...(write.year === null ? {} : { year: write.year }),
        ...(write.eventId === undefined ? {} : { eventId: write.eventId }),
        ...expected,
      },
      options,
    );
  }
  if (splitsHistory) {
    await api.patch('/api/member/profile', { yearsAttended, ...expected }, options);
  }
}
