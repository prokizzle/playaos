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

function getUnsignedDocs(documents: Document[]): Document[] {
  return documents.filter(
    (doc) => doc.status === 'pending' && doc.isRequired && requiresSignature(doc.type),
  );
}

function getMissingFields(profile: MemberProfile): (keyof MemberProfile)[] {
  return REQUIRED_PROFILE_FIELDS.filter((field) => {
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

  if (!profile.attendanceResponse) return 'attendance';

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
  const missingFields = profile ? getMissingFields(profile) : REQUIRED_PROFILE_FIELDS;

  return {
    currentGate,
    isLoading,
    isError: profileQuery.isError || documentsQuery.isError,
    error: profileQuery.error || documentsQuery.error,
    unsignedDocs,
    missingFields,
    profile,
  };
}
