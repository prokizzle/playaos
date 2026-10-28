import { FilterXSS } from 'xss';

// Native-safe sanitizer: no DOM or Node built-ins required by the Metro bundle.
// Contract formatting is retained; executable content, embedded resources and
// author-supplied styles are removed before reaching the WebView.
const contractFilter = new FilterXSS({
  whiteList: {
    a: ['href'],
    b: [],
    blockquote: [],
    br: [],
    div: [],
    em: [],
    h1: [],
    h2: [],
    h3: [],
    h4: [],
    h5: [],
    h6: [],
    i: [],
    li: [],
    ol: [],
    p: [],
    span: [],
    strong: [],
    table: [],
    tbody: [],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
    thead: [],
    tr: [],
    ul: [],
  },
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script', 'style', 'iframe', 'object', 'template', 'svg', 'math'],
  css: false,
});

export function sanitizeDocumentHtml(html: string): string {
  return contractFilter.process(html);
}

export function isDocumentBrowserUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}
