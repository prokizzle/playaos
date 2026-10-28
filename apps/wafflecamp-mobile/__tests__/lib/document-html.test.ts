import { describe, expect, it } from 'vitest';
import { isDocumentBrowserUrl, sanitizeDocumentHtml } from '@/lib/document-html';

describe('document HTML boundary', () => {
  it('retains contract text and structural formatting', () => {
    const html = '<h2>Agreement</h2><p>Read <strong>carefully</strong>.</p><table><tr><td colspan="2">Terms</td></tr></table>';
    expect(sanitizeDocumentHtml(html)).toBe(html);
  });

  it('removes executable content, resources, navigation and author styles', () => {
    const result = sanitizeDocumentHtml('<p onclick="steal()" style="background:url(https://evil.test)">Terms</p><script>steal()</script><iframe src="https://evil.test">fake</iframe><img src="https://evil.test" onerror="steal()"><form action="https://evil.test"><input></form><meta http-equiv="refresh" content="0;url=https://evil.test"><svg><a onload="steal()">fake</a></svg>');
    const document = new DOMParser().parseFromString(result, 'text/html');
    expect(document.body.textContent).toBe('Terms');
    expect(document.querySelector('script, iframe, img, form, input, meta, svg, [onclick], [style]')).toBeNull();
  });

  it.each(['javascript:alert(1)', 'jav&#x61;script:alert(1)', 'data:text/html,evil', 'file:///private/test'])('rejects dangerous href %s', (href) => {
    const result = sanitizeDocumentHtml(`<a href="${href}">Terms</a>`);
    expect(new DOMParser().parseFromString(result, 'text/html').querySelector('a')?.getAttribute('href')).toBe('');
  });

  it.each(['https://example.com/terms', 'http://example.com/terms'])('permits an external browser link %s', (url) => {
    expect(isDocumentBrowserUrl(url)).toBe(true);
  });

  it.each(['file:///private/test', 'javascript:alert(1)', 'data:text/html,evil', 'wafflecamp://login', '//evil.test', 'bad url', 'https://user:password@example.com'])('blocks browser navigation to %s', (url) => {
    expect(isDocumentBrowserUrl(url)).toBe(false);
  });
});
