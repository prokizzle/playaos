import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createWrapper } from './test-utils';

vi.mock('@/hooks/use-documents', () => ({
  useDocuments: vi.fn(),
}));

vi.mock('@/hooks/use-profile', () => ({
  useAnnualProfile: vi.fn(),
}));

import { useDocuments } from '@/hooks/use-documents';
import { useAnnualProfile } from '@/hooks/use-profile';
import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import type { MemberProfile } from '@/types/member';
import type { Document } from '@/types/documents';

const mockUseDocuments = vi.mocked(useDocuments);
const mockUseProfile = vi.mocked(useAnnualProfile);

function makeProfile(overrides: Partial<MemberProfile> = {}): MemberProfile {
  return {
    id: 'user-1',
    name: 'Alice',
    phone: '555-0100',
    emergencyContactName: 'Bob',
    emergencyContactPhone: '555-0101',
    dietaryRestrictions: ['vegan'],
    tshirtSize: 'M',
    transportMode: 'car',
    attendanceResponse: 'attending',
    ...overrides,
  };
}

function makeDoc(overrides: Partial<Document> = {}): Document {
  return {
    id: 'doc-1',
    title: 'Test Doc',
    type: 'agreement',
    status: 'pending',
    isRequired: true,
    signatureId: null,
    signedPdfPath: null,
    ...overrides,
  };
}

describe('useOnboardingStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns loading state when queries are loading', () => {
    mockUseProfile.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.isLoading).toBe(true);
  });

  it('returns "attendance" gate when profile is undefined', () => {
    mockUseProfile.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: { documents: [] },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('attendance');
    // When profile is undefined, all required fields are returned as missing
    expect(result.current.missingFields).toHaveLength(7);
  });

  it('returns "attendance" gate when attendanceResponse is missing', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile({ attendanceResponse: undefined }),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: { documents: [] },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('attendance');
  });

  it('returns "documents" gate when there are unsigned required documents', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: {
        documents: [
          makeDoc({ status: 'pending', isRequired: true, type: 'agreement' }),
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('documents');
    expect(result.current.unsignedDocs).toHaveLength(1);
  });

  it('skips documents gate when docs are signed', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: {
        documents: [
          makeDoc({ status: 'signed', isRequired: true, type: 'agreement' }),
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('complete');
    expect(result.current.unsignedDocs).toHaveLength(0);
  });

  it('skips documents that do not require signature (reference type)', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: {
        documents: [
          makeDoc({ status: 'pending', isRequired: true, type: 'reference' }),
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('complete');
  });

  it('skips non-required docs even if pending', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: {
        documents: [
          makeDoc({ status: 'pending', isRequired: false, type: 'agreement' }),
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('complete');
  });

  it('returns "profile" gate when required fields are missing', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile({ phone: undefined, tshirtSize: undefined }),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: { documents: [] },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('profile');
    expect(result.current.missingFields).toContain('phone');
    expect(result.current.missingFields).toContain('tshirtSize');
  });

  it('returns "profile" gate when dietaryRestrictions is empty array', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile({ dietaryRestrictions: [] }),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: { documents: [] },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('profile');
    expect(result.current.missingFields).toContain('dietaryRestrictions');
  });

  it('returns "complete" gate when all requirements are met', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: { documents: [] },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.currentGate).toBe('complete');
    expect(result.current.missingFields).toHaveLength(0);
    expect(result.current.unsignedDocs).toHaveLength(0);
  });

  it('returns error state when profile query fails', () => {
    const err = new Error('Profile fetch failed');
    mockUseProfile.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: err,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.isError).toBe(true);
    expect(result.current.error).toBe(err);
  });

  it('returns error state when documents query fails', () => {
    const err = new Error('Documents fetch failed');
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: err,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.isError).toBe(true);
    expect(result.current.error).toBe(err);
  });

  it('returns empty unsignedDocs when documents data is undefined', () => {
    mockUseProfile.mockReturnValue({
      data: makeProfile(),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.unsignedDocs).toEqual([]);
    // Without documents data, gate should be 'complete' since profile is valid
    expect(result.current.currentGate).toBe('complete');
  });

  it('checks documents gate before profile gate (priority order)', () => {
    // Profile has missing fields AND there are unsigned docs
    mockUseProfile.mockReturnValue({
      data: makeProfile({ phone: undefined }),
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: {
        documents: [
          makeDoc({ status: 'pending', isRequired: true, type: 'waiver' }),
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    // Documents gate takes priority over profile gate
    expect(result.current.currentGate).toBe('documents');
  });

  it('includes profile in the returned object', () => {
    const profile = makeProfile();
    mockUseProfile.mockReturnValue({
      data: profile,
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    mockUseDocuments.mockReturnValue({
      data: { documents: [] },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });

    expect(result.current.profile).toBe(profile);
  });

  describe('profile read alone in a year with several events (playa-0i3qp.11.4.19)', () => {
    function mockQueries(profile: MemberProfile, documents: Document[] = []) {
      mockUseProfile.mockReturnValue({ data: profile, isLoading: false, isError: false, error: null } as any);
      mockUseDocuments.mockReturnValue({
        data: { documents },
        isLoading: false,
        isError: false,
        error: null,
      } as any);
    }
    const profileOnly = (overrides: Partial<MemberProfile> = {}) =>
      makeProfile({
        profileScope: 'profile',
        profileYear: null,
        attendanceResponse: null,
        transportMode: undefined,
        ...overrides,
      });

    it('has no attendance gate and does not require travel', () => {
      mockQueries(profileOnly());
      const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });
      expect(result.current.currentGate).toBe('complete');
      expect(result.current.requiredFields).not.toContain('transportMode');
      expect(result.current.missingFields).toEqual([]);
    });

    it('still gates on unsigned documents', () => {
      mockQueries(profileOnly(), [makeDoc()]);
      const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });
      expect(result.current.currentGate).toBe('documents');
    });

    it('still gates on missing org-level profile fields', () => {
      mockQueries(profileOnly({ phone: undefined }));
      const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });
      expect(result.current.currentGate).toBe('profile');
      expect(result.current.missingFields).toEqual(['phone']);
    });

    it('keeps the annual gates for every other read', () => {
      mockQueries(makeProfile({ attendanceResponse: null }));
      const { result } = renderHook(() => useOnboardingStatus(), { wrapper: createWrapper() });
      expect(result.current.currentGate).toBe('attendance');
      expect(result.current.requiredFields).toContain('transportMode');
    });
  });
});
