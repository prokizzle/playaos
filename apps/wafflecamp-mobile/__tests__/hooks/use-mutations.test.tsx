import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { createWrapper, createTestQueryClient } from './test-utils';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({}),
    post: vi.fn().mockResolvedValue({ signingUrl: 'https://sign.test' }),
    put: vi.fn().mockResolvedValue({ id: '1', name: 'Updated' }),
    patch: vi.fn().mockResolvedValue({ id: '1', name: 'Updated' }),
    delete: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock('@/lib/supabase', () => {
  const single = vi.fn().mockResolvedValue({ data: {}, error: null });
  const selectAfterUpdate = vi.fn().mockReturnValue({ single, maybeSingle: single });
  const eqAfterUpdate = vi.fn().mockReturnValue({ select: selectAfterUpdate, single });
  const updateFn = vi.fn().mockReturnValue({ eq: eqAfterUpdate });

  const eqAfterSelect = vi.fn().mockReturnValue({ single, maybeSingle: single });
  const selectFn = vi.fn().mockReturnValue({ eq: eqAfterSelect });

  return {
    apiBaseUrl: 'https://api.test',
    supabaseUrl: 'https://auth.test',
    supabase: {
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
      from: vi.fn().mockReturnValue({
        select: selectFn,
        update: updateFn,
      }),
    },
  };
});

vi.mock('@/stores/auth-store', () => {
  const useAuthStore = vi.fn((selector: any) =>
    selector({ session: { user: { id: 'user-1' } } }),
  );
  (useAuthStore as any).getState = () => ({ session: { user: { id: 'user-1' } } });
  return { useAuthStore };
});

import { api } from '@/lib/api';
import { useSignUpForShift, useCancelShift } from '@/hooks/use-shifts';
import {
  useGetDocumentDownloadUrl,
  useGetSigningUrl,
  useSignDocument,
} from '@/hooks/use-documents';
import { useUpdateProfile } from '@/hooks/use-profile';
import { useSaveDraft, useSubmitApplication } from '@/hooks/use-application';


describe('mutation onSuccess callbacks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('useSignUpForShift calls api.post and invalidates queries on success', async () => {
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSignUpForShift(), { wrapper });

    await act(async () => {
      result.current.mutate('shift-123');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith('/api/member/shifts', { shiftId: 'shift-123' }, { expectedAuthUserId: 'user-1' });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['shifts'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
  });

  it('useCancelShift calls api.delete and invalidates queries on success', async () => {
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useCancelShift(), { wrapper });

    await act(async () => {
      result.current.mutate('signup-456');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.delete).toHaveBeenCalledWith('/api/member/shifts?signupId=signup-456', undefined, { expectedAuthUserId: 'user-1' });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['shifts'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
  });

  it('useGetSigningUrl calls api.post with documentId', async () => {
    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useGetSigningUrl(), { wrapper });

    await act(async () => {
      result.current.mutate('doc-789');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith('/api/member/documents/signing-url', { documentId: 'doc-789' });
  });

  it('useSignDocument posts payload and invalidates documents query', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ success: true });
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSignDocument(), { wrapper });

    await act(async () => {
      result.current.mutate({
        documentId: 'doc-1',
        signatureDataUrl: 'data:image/png;base64,abcd',
        legalName: 'Ada Lovelace',
      });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith('/api/member/documents/sign', {
      documentId: 'doc-1',
      signatureDataUrl: 'data:image/png;base64,abcd',
      legalName: 'Ada Lovelace',
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['documents', 'user-1'] });
  });

  it('useGetDocumentDownloadUrl posts filePath to download-url endpoint', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ url: 'https://cdn.example.com/signed.pdf' });
    const queryClient = createTestQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useGetDocumentDownloadUrl(), { wrapper });

    await act(async () => {
      result.current.mutate('camp-docs/2026/waiver.pdf');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith('/api/member/documents/download-url', {
      filePath: 'camp-docs/2026/waiver.pdf',
    });
    expect(result.current.data).toEqual({ url: 'https://cdn.example.com/signed.pdf' });
  });

  it('useUpdateProfile saves through the guarded member API and invalidates queries on success', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ id: 'profile-1', profileYear: 2030, profileBackend: 'playaos', profileWriteVersion: 1 })
      .mockResolvedValueOnce({ id: 'profile-1', profileYear: 2030, profileBackend: 'playaos', profileWriteVersion: 1 });
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useUpdateProfile(), { wrapper });

    await act(async () => {
      result.current.mutate({ firstName: 'Updated', lastName: 'Name' });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.patch).toHaveBeenCalledWith('/api/member/profile', {
      firstName: 'Updated', lastName: 'Name', year: 2030,
      expectedProfileId: 'profile-1', expectedBackend: 'playaos',
    }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['profile', 'api-v1', 'user-1', 'https://api.test'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['gates'] });
  });

  it('useSaveDraft calls api.patch and invalidates application queries on success', async () => {
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSaveDraft(), { wrapper });

    await act(async () => {
      result.current.mutate({ draft: { answers: {} } as any });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.patch).toHaveBeenCalledWith('/api/member/application', { answers: {} }, expect.any(Object));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['application'] });
  });

  it('useSubmitApplication calls api.post and invalidates application queries on success', async () => {
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSubmitApplication(), { wrapper });

    await act(async () => {
      result.current.mutate({ answers: {} } as any);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith('/api/member/application', { answers: {} });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['application'] });
  });


});
