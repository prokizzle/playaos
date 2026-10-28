import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebViewProps } from 'react-native-webview';
import { DocumentPreview } from '@/components/member/document-preview';
import type { Document } from '@/types/documents';

const { preview, openUrl, mutate } = vi.hoisted(() => ({
  preview: { props: {} as WebViewProps }, openUrl: vi.fn().mockResolvedValue(undefined), mutate: vi.fn(),
}));
vi.mock('react-native-webview', () => ({ WebView: (props: WebViewProps) => { preview.props = props; return null; } }));
vi.mock('@/lib/browser', () => ({ openUrl }));
vi.mock('@/hooks/use-documents', () => ({ useGetDocumentDownloadUrl: () => ({ mutate, isPending: false }) }));
const document: Document = {
  id: 'contract', title: 'Agreement', type: 'agreement', status: 'pending',
  isRequired: true, signatureId: null, signedPdfPath: null, filePath: null,
  externalUrl: null, htmlContent: '<h2>Terms</h2><script>steal()</script><iframe src="https://evil.test"></iframe>',
};

beforeEach(() => vi.clearAllMocks());

describe('document preview WebView', () => {
  it('sanitizes content and disables script, resources and local file access', () => {
    render(<DocumentPreview document={document} />);
    expect(preview.props.javaScriptEnabled).toBe(false);
    expect(preview.props.domStorageEnabled).toBe(false);
    expect(preview.props.allowFileAccess).toBe(false);
    expect(preview.props.allowUniversalAccessFromFileURLs).toBe(false);
    const source = preview.props.source;
    if (!source || !('html' in source)) throw new Error('Expected inline document');
    expect(source.html).toContain("default-src 'none'");
    expect(source.html).toContain('<h2>Terms</h2>');
    expect(source.html).not.toMatch(/<script|<iframe|steal\(\)/);
  });

  it('allows only the blank document and opens explicit top-level http(s) links externally', () => {
    render(<DocumentPreview document={document} />);
    const navigate = (url: string, isTopFrame = true) => preview.props.onShouldStartLoadWithRequest?.({ url, isTopFrame } as Parameters<NonNullable<WebViewProps['onShouldStartLoadWithRequest']>>[0]);
    expect(navigate('about:blank')).toBe(true);
    for (const url of ['file:///private/test', 'data:text/html,evil', 'javascript:alert(1)', 'wafflecamp://sign-in', 'about:srcdoc']) expect(navigate(url)).toBe(false);
    expect(navigate('https://evil.test/frame', false)).toBe(false);
    expect(openUrl).not.toHaveBeenCalled();
    expect(navigate('https://example.com/terms')).toBe(false);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://example.com/terms');
  });
});

it('keeps signed downloads static and restricts navigation to their issued URL', () => {
  const url = 'https://storage.example.com/signed/contract.pdf?token=test';
  mutate.mockImplementationOnce((_path: string, callbacks: { onSuccess: (result: { url: string }) => void }) => callbacks.onSuccess({ url }));
  render(<DocumentPreview document={{ ...document, htmlContent: null, filePath: 'private/contract.pdf' }} />);
  expect(preview.props.source).toEqual({ uri: url });
  expect(preview.props.javaScriptEnabled).toBe(false);
  expect(preview.props.allowFileAccess).toBe(false);
  const navigate = (target: string) => preview.props.onShouldStartLoadWithRequest?.({ url: target } as Parameters<NonNullable<WebViewProps['onShouldStartLoadWithRequest']>>[0]);
  expect(navigate(url)).toBe(true);
  expect(navigate('file:///private/test')).toBe(false);
  expect(navigate('https://evil.test')).toBe(false);
});
