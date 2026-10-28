import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DocumentRow } from '@/components/member/document-row';
import type { Document } from '@/types/documents';

const mockOpenUrl = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/browser', () => ({
  openUrl: (...args: unknown[]) => mockOpenUrl(...args),
}));

const mockShowToast = vi.fn();
vi.mock('@/stores/toast-store', () => ({
  useToastStore: Object.assign(vi.fn(), {
    getState: () => ({ showToast: mockShowToast }),
  }),
}));

vi.mock('@/lib/logger', () => ({
  logger: { captureException: vi.fn() },
}));

const mockMutate = vi.fn();
vi.mock('@/hooks/use-documents', () => ({
  useGetDocumentDownloadUrl: () => ({
    mutate: (...args: unknown[]) => mockMutate(...args),
    isPending: false,
  }),
}));

vi.mock('react-native-paper', () => {
  const Card = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  Card.Content = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  return {
    Button: ({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    Card,
    useTheme: () => ({ colors: { onBackground: '#000', onSurfaceVariant: '#666' } }),
  };
});

function makeDoc(overrides: Partial<Document>): Document {
  return {
    id: 'doc-1',
    title: 'Camp Handbook',
    type: 'reference',
    status: 'not_applicable',
    isRequired: false,
    signatureId: null,
    signedPdfPath: null,
    filePath: null,
    externalUrl: null,
    htmlContent: null,
    ...overrides,
  };
}

describe('DocumentRow resources tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders a View button that opens externalUrl for a resource doc', async () => {
    const doc = makeDoc({ externalUrl: 'https://wafflecamp.example/handbook.pdf' });

    render(<DocumentRow doc={doc} />);

    const viewButton = await screen.findByText('View');
    fireEvent.click(viewButton);

    await waitFor(() =>
      expect(mockOpenUrl).toHaveBeenCalledWith('https://wafflecamp.example/handbook.pdf'),
    );
  });

  it('renders a View button that fetches download URL for a storage filePath', async () => {
    const doc = makeDoc({ filePath: 'camp/handbook.pdf' });

    render(<DocumentRow doc={doc} />);

    const viewButton = await screen.findByText('View');
    fireEvent.click(viewButton);

    expect(mockMutate).toHaveBeenCalledWith('camp/handbook.pdf', expect.any(Object));
  });

  it('falls back to legacy url field when externalUrl is missing', async () => {
    const doc = makeDoc({ url: 'https://wafflecamp.example/legacy.pdf' });

    render(<DocumentRow doc={doc} />);

    const viewButton = await screen.findByText('View');
    fireEvent.click(viewButton);

    await waitFor(() =>
      expect(mockOpenUrl).toHaveBeenCalledWith('https://wafflecamp.example/legacy.pdf'),
    );
  });

  it('prefers signed PDF over external URL when doc is signed', async () => {
    const doc = makeDoc({
      type: 'waiver',
      status: 'signed',
      signedPdfPath: 'signed/doc-1.pdf',
      externalUrl: 'https://template.example/waiver.pdf',
    });

    render(<DocumentRow doc={doc} />);

    fireEvent.click(await screen.findByText('View Signed Copy'));
    expect(mockMutate).toHaveBeenCalledWith('signed/doc-1.pdf', expect.any(Object));
    expect(mockOpenUrl).not.toHaveBeenCalled();
  });

  it('renders no view button when no url, filePath, or signed pdf is present', () => {
    const doc = makeDoc({});

    render(<DocumentRow doc={doc} />);

    expect(screen.queryByText('View')).toBeNull();
    expect(screen.queryByText('View Signed Copy')).toBeNull();
  });

  it('renders only Sign button (not View) for a to-sign doc with externalUrl', () => {
    const doc = makeDoc({
      type: 'waiver',
      status: 'pending',
      externalUrl: 'https://template.example/waiver.pdf',
    });
    const onSign = vi.fn();

    render(<DocumentRow doc={doc} onSign={onSign} />);

    expect(screen.getByText('Sign')).toBeTruthy();
    expect(screen.queryByText('View')).toBeNull();
  });
});
