import { useDocuments } from '@/hooks/use-documents';
import { useAnnualProfile } from '@/hooks/use-profile';
import type { Document } from '@/types/documents';
import { requiresSignature } from '@/types/documents';
import type { MemberProfile } from '@/types/member';

export type OnboardingGate = 'attendance' | 'documents' | 'profile' | 'complete';

const REQUIRED_PROFILE_FIELDS: (keyof MemberProfile)[] = [
  'name',
  'phone',
  'emergencyContactName',
  'emergencyContactPhone',
  'dietaryRestrictions',
  'tshirtSize',
  'transportMode',
];

/**
 * A profile read alone (a year with several events, none picked) has no annual answer, so travel
 * is not required there: it is answered per event under the picker (playa-0i3qp.11.4.19).
 */
const PROFILE_ONLY_REQUIRED_FIELDS = REQUIRED_PROFILE_FIELDS.filter(
  (field) => field !== 'transportMode',
);

function isProfileOnly(profile: MemberProfile | undefined): boolean {
  return profile?.profileScope === 'profile';
}

export function requiredProfileFields(profile: MemberProfile | undefined): (keyof MemberProfile)[] {
  return isProfileOnly(profile) ? PROFILE_ONLY_REQUIRED_FIELDS : REQUIRED_PROFILE_FIELDS;
}

function getUnsignedDocs(documents: Document[]): Document[] {
  return documents.filter(
    (doc) => doc.status === 'pending' && doc.isRequired && requiresSignature(doc.type),
  );
}

function getMissingFields(profile: MemberProfile): (keyof MemberProfile)[] {
  return requiredProfileFields(profile).filter((field) => {
    const value = profile[field];
    if (Array.isArray(value)) return value.length === 0;
    return !value;
  });
}

function determineGate(
  profile: MemberProfile | undefined,
  documents: Document[] | undefined,
): OnboardingGate {
  if (!profile) return 'attendance';

  // No attendance gate without an annual answer: attendance is per event under the picker.
  if (!isProfileOnly(profile) && !profile.attendanceResponse) return 'attendance';

  if (documents) {
    const unsigned = getUnsignedDocs(documents);
    if (unsigned.length > 0) return 'documents';
  }

  const missing = getMissingFields(profile);
  if (missing.length > 0) return 'profile';

  return 'complete';
}

export function useOnboardingStatus() {
  // Annual, never the picked event: see useAnnualProfile.
  const profileQuery = useAnnualProfile();
  const documentsQuery = useDocuments();

  const profile = profileQuery.data;
  const documents = documentsQuery.data?.documents;
  const isLoading = profileQuery.isLoading || documentsQuery.isLoading;

  const currentGate = determineGate(profile, documents);
  const unsignedDocs = documents ? getUnsignedDocs(documents) : [];
  const requiredFields = requiredProfileFields(profile);
  const missingFields = profile ? getMissingFields(profile) : requiredFields;

  return {
    currentGate,
    isLoading,
    isError: profileQuery.isError || documentsQuery.isError,
    error: profileQuery.error || documentsQuery.error,
    unsignedDocs,
    missingFields,
    requiredFields,
    profile,
  };
}
