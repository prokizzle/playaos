import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Document } from '@/types/documents';

const { capturedButtons, mockCaptureException, mockMutateAsync, mockShowToast } = vi.hoisted(() => ({
  capturedButtons: [] as Array<Record<string, unknown>>,
  mockCaptureException: vi.fn(),
  mockMutateAsync: vi.fn(),
  mockShowToast: vi.fn(),
}));

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    Button: (props: Record<string, unknown>) => {
      capturedButtons.push(props);
      return <span>{props.children as React.ReactNode}</span>;
    },
  };
});

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/hooks/use-documents', async (importOriginal) => ({
  signRequest: (await importOriginal<typeof import('@/hooks/use-documents')>()).signRequest,
  useSignDocument: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
  }),
}));

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    data: { firstName: 'Alice', lastName: 'Camper' },
  }),
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    captureException: mockCaptureException,
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('@/lib/user-error', () => ({
  getUserErrorMessage: (_error: unknown, _context: string, fallback: string) => fallback,
}));

vi.mock('@/stores/toast-store', () => ({
  useToastStore: {
    getState: () => ({ showToast: mockShowToast }),
  },
}));

vi.mock('@/components/member/sign-document-modal', () => ({
  SignDocumentModal: ({
    document,
    visible,
    defaultLegalName,
    onSign,
  }: {
    document: Document | null;
    visible: boolean;
    defaultLegalName?: string;
    onSign: (
      documentId: string,
      signatureDataUrl: string,
      legalName: string,
    ) => Promise<{ signatureId: string; signedPdfPath: string | null }>;
  }) =>
    visible && document ? (
      <div>
        <span>Signing {document.title}</span>
        <span>Legal name {defaultLegalName}</span>
        <button
          type="button"
          onClick={() => {
            onSign(document.id, 'data:image/png;base64,abc', defaultLegalName ?? '').catch(
              () => undefined,
            );
          }}
        >
          Submit signature
        </button>
      </div>
    ) : null,
}));

import { DocumentSigningGate } from '@/components/onboarding/document-signing-gate';

function makeDocument(overrides: Partial<Document> = {}): Document {
  return {
    id: 'doc-1',
    title: 'Agreement',
    type: 'agreement',
    status: 'pending',
    isRequired: true,
    filePath: null,
    externalUrl: null,
    htmlContent: null,
    signatureId: null,
    signedPdfPath: null,
    ...overrides,
  };
}

describe('DocumentSigningGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedButtons.length = 0;
  });

  it('opens the next remaining document from the CTA', () => {
    render(
      <DocumentSigningGate
        unsignedDocs={[
          makeDocument({ id: 'doc-1', title: 'Camp Agreement' }),
          makeDocument({ id: 'doc-2', title: 'Photo Release' }),
        ]}
      />,
    );

    const cta = capturedButtons.find((button) => button.children === 'Review & sign next document');
    expect(cta).toBeDefined();

    act(() => {
      (cta?.onPress as () => void)();
    });

    expect(screen.getByText('Signing Camp Agreement')).toBeTruthy();
    expect(screen.getByText('Legal name Alice Camper')).toBeTruthy();
  });

  it('opens the tapped document from the list', () => {
    render(
      <DocumentSigningGate
        unsignedDocs={[
          makeDocument({ id: 'doc-1', title: 'Camp Agreement' }),
          makeDocument({ id: 'doc-2', title: 'Photo Release' }),
        ]}
      />,
    );

    fireEvent.click(screen.getByLabelText('Review and sign Photo Release'));

    expect(screen.getByText('Signing Photo Release')).toBeTruthy();
  });

  it('submits the selected document signature', async () => {
    mockMutateAsync.mockResolvedValueOnce({ signatureId: 'sig-1', signedPdfPath: null });

    render(
      <DocumentSigningGate
        unsignedDocs={[
          makeDocument({ id: 'doc-1', title: 'Camp Agreement' }),
          makeDocument({ id: 'doc-2', title: 'Photo Release' }),
        ]}
      />,
    );

    fireEvent.click(screen.getByLabelText('Review and sign Photo Release'));
    fireEvent.click(screen.getByText('Submit signature'));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        documentId: 'doc-2',
        signatureDataUrl: 'data:image/png;base64,abc',
        legalName: 'Alice Camper',
      });
    });
  });

  it('signs in the event of the document it opened', async () => {
    render(
      <DocumentSigningGate
        unsignedDocs={[makeDocument({ id: 'doc-1', title: 'Camp Agreement', eventId: 'event-a' })]}
      />,
    );

    fireEvent.click(screen.getByLabelText('Review and sign Camp Agreement'));
    fireEvent.click(screen.getByText('Submit signature'));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        documentId: 'doc-1',
        signatureDataUrl: 'data:image/png;base64,abc',
        legalName: 'Alice Camper',
        eventId: 'event-a',
      });
    });
  });

  it('logs and toasts when document signing fails', async () => {
    const error = new Error('Sign failed');
    mockMutateAsync.mockRejectedValueOnce(error);

    render(
      <DocumentSigningGate unsignedDocs={[makeDocument({ id: 'doc-1', title: 'Camp Agreement' })]} />,
    );

    fireEvent.click(screen.getByLabelText('Review and sign Camp Agreement'));
    fireEvent.click(screen.getByText('Submit signature'));

    await waitFor(() => {
      expect(mockCaptureException).toHaveBeenCalledWith(error, {
        context: 'document-gate-sign',
        documentId: 'doc-1',
      });
    });
    expect(mockShowToast).toHaveBeenCalledWith('error', 'Failed to sign document.');
  });
});
