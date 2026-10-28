import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createWrapper } from './test-utils';

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({}),
    post: vi.fn().mockResolvedValue({}),
    put: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: {}, error: null }),
          gte: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue({ data: [], error: null }),
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
          order: vi.fn().mockReturnValue({
            range: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
        gte: vi.fn().mockReturnValue({
          order: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
        in: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            or: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                range: vi.fn().mockResolvedValue({ data: [], error: null }),
              }),
            }),
            order: vi.fn().mockReturnValue({
              range: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/queries/dashboard', () => ({
  fetchDashboardData: vi.fn().mockResolvedValue({
    profileResult: { data: { id: '1', name: 'Test', email: 'test@test.com', role: 'member', status: 'active', referral_code: 'ABC' }, error: null },
    paymentResult: { data: null, error: null },
    shelterResult: { data: null, error: null },
    shiftsResult: { data: [], error: null },
    unsignedDocsResult: { count: 0, data: null, error: null },
    datesResult: { data: [], error: null },
  }),
}));

vi.mock('@/lib/queries/profiles', () => ({
  getMyProfile: vi.fn().mockResolvedValue({ data: { id: '1' }, error: null }),
  listDirectoryProfiles: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

vi.mock('@/lib/queries/shifts', () => ({
  getAvailableShifts: vi.fn().mockResolvedValue({ data: [], error: null }),
  getMyShiftSignups: vi.fn().mockResolvedValue({ data: [], error: null }),
  getUserShiftIds: vi.fn().mockResolvedValue({ data: [] }),
}));

const mockUseAuthStore = vi.fn((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (...args: [any]) => mockUseAuthStore(...args),
}));

import { useDashboard } from '@/hooks/use-dashboard';
import { useDirectory } from '@/hooks/use-directory';
import { useAvailableShifts, useMyShifts, useSignUpForShift, useCancelShift } from '@/hooks/use-shifts';
import { useDocuments, useGetSigningUrl } from '@/hooks/use-documents';
import { usePayments } from '@/hooks/use-payments';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { useGates } from '@/hooks/use-gates';
import { useApplication, useSaveDraft, useSubmitApplication } from '@/hooks/use-application';

import { usePacking } from '@/hooks/use-packing';

describe('hook wrappers', () => {
  it('useDashboard returns query result', () => {
    const { result } = renderHook(() => useDashboard(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
    expect(result.current).toHaveProperty('data');
  });

  it('useDirectory returns query result', () => {
    const { result } = renderHook(() => useDirectory('test', 0), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useAvailableShifts returns query result', () => {
    const { result } = renderHook(() => useAvailableShifts(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useMyShifts returns query result', () => {
    const { result } = renderHook(() => useMyShifts(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useSignUpForShift returns mutation result', () => {
    const { result } = renderHook(() => useSignUpForShift(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('mutate');
    expect(result.current).toHaveProperty('isPending');
  });

  it('useCancelShift returns mutation result', () => {
    const { result } = renderHook(() => useCancelShift(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('mutate');
  });

  it('useDocuments returns query result', () => {
    const { result } = renderHook(() => useDocuments(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useGetSigningUrl returns mutation result', () => {
    const { result } = renderHook(() => useGetSigningUrl(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('mutateAsync');
  });

  it('usePayments returns query result', () => {
    const { result } = renderHook(() => usePayments(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useProfile returns query result', () => {
    const { result } = renderHook(() => useProfile(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useUpdateProfile returns mutation result', () => {
    const { result } = renderHook(() => useUpdateProfile(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('mutateAsync');
  });

  it('useGates returns query result', () => {
    const { result } = renderHook(() => useGates(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useApplication returns query result', () => {
    const { result } = renderHook(() => useApplication(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('data');
    expect(result.current).toHaveProperty('isLoading');
  });

  it('useSaveDraft returns mutation result', () => {
    const { result } = renderHook(() => useSaveDraft(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('mutate');
    expect(result.current).toHaveProperty('mutateAsync');
  });

  it('useSubmitApplication returns mutation result', () => {
    const { result } = renderHook(() => useSubmitApplication(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('mutate');
  });



  it('usePacking returns query result', () => {
    const { result } = renderHook(() => usePacking(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('data');
    expect(result.current).toHaveProperty('isLoading');
  });

});

describe('hook wrappers with no session', () => {
  it('useDashboard handles null userId', () => {
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: null }));
    const { result } = renderHook(() => useDashboard(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  });

  it('usePayments handles null userId', () => {
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: null }));
    const { result } = renderHook(() => usePayments(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  });

  it('useProfile handles null userId', () => {
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: null }));
    const { result } = renderHook(() => useProfile(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  });

  it('useAvailableShifts handles null userId', () => {
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: null }));
    const { result } = renderHook(() => useAvailableShifts(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  });

  it('useMyShifts handles null userId', () => {
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: null }));
    const { result } = renderHook(() => useMyShifts(), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
    mockUseAuthStore.mockImplementation((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  });

  it('useDirectory with default offset', () => {
    const { result } = renderHook(() => useDirectory('test'), { wrapper: createWrapper() });
    expect(result.current).toHaveProperty('isLoading');
  });
});
