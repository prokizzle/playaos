import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth-store';
import type { Document, DocumentsResponse, SigningURLResponse } from '@/types/documents';
import type { SignDocumentRequest, SignDocumentResponse } from '@/types/sign-document';

/** Maps API documents (camelCase or snake_case) to app `Document` shape. */
export function mapDocumentFromApi(raw: Record<string, unknown>): Document {
  const r = raw;
  return {
    id: String(r.id ?? ''),
    title: String(r.title ?? ''),
    description: typeof r.description === 'string' ? r.description : undefined,
    type: r.type as Document['type'],
    status: r.status as Document['status'],
    url: typeof r.url === 'string' ? r.url : undefined,
    signedAt: typeof r.signedAt === 'string' ? r.signedAt : undefined,
    dueDate: typeof r.dueDate === 'string' ? r.dueDate : undefined,
    isRequired: Boolean(r.isRequired),
    documensoTemplateId:
      typeof r.documensoTemplateId === 'string' ? r.documensoTemplateId : undefined,
    filePath: (r.filePath ?? r.file_path ?? null) as string | null,
    externalUrl: (r.externalUrl ?? r.external_url ?? null) as string | null,
    htmlContent: (r.htmlContent ?? r.html_content ?? null) as string | null,
    signatureId: (r.signatureId ?? r.signature_id ?? null) as string | null,
    signedPdfPath: (r.signedPdfPath ?? r.signed_pdf_path ?? null) as string | null,
  };
}

export const documentsQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: queryKeys.documents(userId),
    queryFn: async () => {
      const res = await api.get<{
        documents: Record<string, unknown>[];
        unsignedCount: number;
      }>('/api/member/documents');
      return {
        unsignedCount: res.unsignedCount,
        documents: res.documents.map(mapDocumentFromApi),
      } satisfies DocumentsResponse;
    },
    enabled: !!userId,
  });

export function useDocuments() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(documentsQueryOptions(userId || ''));
}

export function useGetSigningUrl() {
  return useMutation({
    mutationFn: (documentId: string) =>
      api.post<SigningURLResponse>('/api/member/documents/signing-url', { documentId }),
  });
}

export function useSignDocument() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: (data: SignDocumentRequest) =>
      api.post<SignDocumentResponse>('/api/member/documents/sign', data),
    onSuccess: () => {
      if (userId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.documents(userId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      }
    },
  });
}

interface DownloadUrlResponse {
  url: string;
}

export function useGetDocumentDownloadUrl() {
  return useMutation({
    mutationFn: (filePath: string) =>
      api.post<DownloadUrlResponse>('/api/member/documents/download-url', { filePath }),
  });
}
