import type { SignDocumentRequest } from '@/types/sign-document';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { createWrapper } from './test-utils';
import { mapDocumentFromApi } from '@/hooks/use-documents';

const { apiMock, sessionMock } = vi.hoisted(() => ({
  apiMock: { get: vi.fn(), post: vi.fn() },
  sessionMock: { user: { id: 'user-1' } },
}));

vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (s: { session: typeof sessionMock | null }) => unknown) =>
    selector({ session: sessionMock }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('mapDocumentFromApi', () => {
  it('maps snake_case API fields to camelCase Document', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'pending',
      isRequired: true,
      file_path: '/storage/waiver.pdf',
      external_url: null,
      html_content: null,
    });
    expect(doc.filePath).toBe('/storage/waiver.pdf');
    expect(doc.externalUrl).toBeNull();
    expect(doc.htmlContent).toBeNull();
  });

  it('prefers camelCase when both shapes are present', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'pending',
      isRequired: true,
      filePath: '/a',
      file_path: '/b',
    });
    expect(doc.filePath).toBe('/a');
  });

  it('maps camelCase signatureId and signedPdfPath', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'signed',
      isRequired: true,
      signatureId: 'sig-abc',
      signedPdfPath: '/storage/signed/waiver.pdf',
    });
    expect(doc.signatureId).toBe('sig-abc');
    expect(doc.signedPdfPath).toBe('/storage/signed/waiver.pdf');
  });

  it('maps snake_case signature_id and signed_pdf_path', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'signed',
      isRequired: true,
      signature_id: 'sig-xyz',
      signed_pdf_path: '/storage/signed/waiver-v2.pdf',
    });
    expect(doc.signatureId).toBe('sig-xyz');
    expect(doc.signedPdfPath).toBe('/storage/signed/waiver-v2.pdf');
  });

  it('returns null for signatureId and signedPdfPath when fields are absent', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'pending',
      isRequired: true,
    });
    expect(doc.signatureId).toBeNull();
    expect(doc.signedPdfPath).toBeNull();
  });

  it('maps optional string fields when present', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'signed',
      isRequired: false,
      description: 'Sign this',
      url: 'https://example.com/doc.pdf',
      signedAt: '2024-01-01T00:00:00Z',
      dueDate: '2024-02-01',
      documensoTemplateId: 'tmpl-abc',
    });
    expect(doc.description).toBe('Sign this');
    expect(doc.url).toBe('https://example.com/doc.pdf');
    expect(doc.signedAt).toBe('2024-01-01T00:00:00Z');
    expect(doc.dueDate).toBe('2024-02-01');
    expect(doc.documensoTemplateId).toBe('tmpl-abc');
  });

  it('returns undefined for optional string fields when not strings', () => {
    const doc = mapDocumentFromApi({
      id: 'd1',
      title: 'Waiver',
      type: 'waiver',
      status: 'pending',
      isRequired: true,
      description: 42,
      url: null,
      signedAt: false,
      dueDate: {},
      documensoTemplateId: 0,
    });
    expect(doc.description).toBeUndefined();
    expect(doc.url).toBeUndefined();
    expect(doc.signedAt).toBeUndefined();
    expect(doc.dueDate).toBeUndefined();
    expect(doc.documensoTemplateId).toBeUndefined();
  });
});

describe('useSignDocument', () => {
  it('invalidates documents and dashboard after a successful signature', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { useSignDocument } = await import('@/hooks/use-documents');
    const { result } = renderHook(() => useSignDocument(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client: queryClient }, children),
    });

    await act(async () => {
      await result.current.mutateAsync({ documentId: 'doc-1', signature: 'data' } as never);
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['documents', 'user-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
    await waitFor(() => {
      expect(apiMock.post).toHaveBeenCalledWith(
        '/api/member/documents/sign',
        expect.objectContaining({ documentId: 'doc-1' }),
      );
    });
  });
});

describe('document signing scope (#2364 review)', () => {
  async function sign(request: SignDocumentRequest, cached?: Record<string, unknown>) {
    apiMock.post.mockResolvedValueOnce({ success: true, signatureId: 'sig' });
    const queryClient = new QueryClient();
    if (cached) queryClient.setQueryData(['documents', 'user-1'], cached);
    const { useSignDocument } = await import('@/hooks/use-documents');
    const { result } = renderHook(() => useSignDocument(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client: queryClient }, children),
    });
    await act(async () => {
      await result.current.mutateAsync(request);
    });
    return apiMock.post.mock.calls.at(-1)?.[1] as Record<string, unknown>;
  }

  it('signs for the opened document even after the list refetched into another event', async () => {
    const { signRequest } = await import('@/hooks/use-documents');
    // Opened while the list was event A; the cache has since moved to event B.
    const request = signRequest({ id: 'doc-1', eventId: 'event-a' }, 'data:', 'Ada');
    const body = await sign(request, { documents: [], unsignedCount: 0, eventId: 'event-b' });
    expect(body).toMatchObject({ documentId: 'doc-1', eventId: 'event-a' });
  });

  it('sends null for a document read on the annual path', async () => {
    const { signRequest } = await import('@/hooks/use-documents');
    expect(signRequest({ id: 'doc-1', eventId: null }, 'data:', 'Ada')).toHaveProperty('eventId', null);
  });

  it('leaves eventId out when the server did not return one', async () => {
    const { signRequest } = await import('@/hooks/use-documents');
    const request = signRequest({ id: 'doc-1' }, 'data:', 'Ada');
    expect(request).not.toHaveProperty('eventId');
    expect(await sign(request, { documents: [], unsignedCount: 0, eventId: 'event-b' })).not.toHaveProperty('eventId');
  });

  it('stamps the list eventId on every document from GET /api/member/documents', async () => {
    apiMock.get.mockResolvedValueOnce({ documents: [{ id: 'doc-1' }], unsignedCount: 1, eventId: 'event-a' });
    const { documentsQueryOptions } = await import('@/hooks/use-documents');
    const queryFn = documentsQueryOptions('user-1').queryFn as unknown as () => Promise<Record<string, unknown>>;
    await expect(queryFn()).resolves.toMatchObject({ eventId: 'event-a', documents: [{ id: 'doc-1', eventId: 'event-a' }] });
  });

  it('leaves documents unstamped when the server returns no eventId', async () => {
    apiMock.get.mockResolvedValueOnce({ documents: [{ id: 'doc-1' }], unsignedCount: 1 });
    const { documentsQueryOptions } = await import('@/hooks/use-documents');
    const queryFn = documentsQueryOptions('user-1').queryFn as unknown as () => Promise<{ documents: object[] }>;
    const res = await queryFn();
    expect(res.documents[0]).not.toHaveProperty('eventId');
  });
});
