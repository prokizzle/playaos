import { api } from '@/lib/api';
import { toProfilePatch } from '@/lib/services/profile-payload';
import { apiBaseUrl, supabase } from '@/lib/supabase';
import type { MemberProfile } from '@/types/member';

export interface ProfileApiWrite {
  authUserId: string;
  profileId: string;
  backend: 'legacy' | 'playaos';
  apiBaseUrl: string;
  year: number;
  patch: Record<string, unknown>;
}

export function createProfileApiWrite(
  authUserId: string,
  profile: MemberProfile,
  data: Partial<MemberProfile>,
): ProfileApiWrite {
  if (
    !profile.id ||
    profile.profileApiBaseUrl !== apiBaseUrl ||
    profile.profileWriteVersion !== 1 ||
    !Number.isInteger(profile.profileYear) ||
    (profile.profileBackend !== 'legacy' && profile.profileBackend !== 'playaos')
  ) {
    throw new Error('Refresh your profile while online before saving.');
  }
  const year = profile.profileYear;
  if (year === undefined) throw new Error('Profile year is missing');
  return {
    authUserId,
    profileId: profile.id,
    backend: profile.profileBackend,
    apiBaseUrl,
    year,
    patch: toProfilePatch(data),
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
    !Number.isInteger(write.year) ||
    (write.backend !== 'legacy' && write.backend !== 'playaos')
  ) {
    throw new Error('Profile save target changed. Your pending edit has been retained.');
  }
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || session?.user.id !== write.authUserId) {
    throw new Error('Sign in to the account that created this profile edit before retrying.');
  }
  if (!isCurrent()) throw new Error('Profile replay was cancelled.');
  const current = await api.get<MemberProfile>('/api/member/profile');
  if (
    current.id !== write.profileId ||
    current.profileBackend !== write.backend ||
    current.profileWriteVersion !== 1
  ) {
    throw new Error('Profile save target changed. Your pending edit has been retained.');
  }
  if (!isCurrent()) throw new Error('Profile replay was cancelled.');
  // The server verifies these expectations again, closing a transition after preflight.
  // Captured year deliberately wins over the current active year on delayed replay.
  await api.patch('/api/member/profile', {
    ...write.patch,
    year: write.year,
    expectedProfileId: write.profileId,
    expectedBackend: write.backend,
  });
}
