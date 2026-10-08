import sanitizeHtml from "sanitize-html";

const SAFE_RELATIVE_HREF_PREFIXES = ["/", "./", "../", "#", "?"] as const;

const CONTRACT_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "a",
    "blockquote",
    "br",
    "em",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "li",
    "ol",
    "p",
    "strong",
    "table",
    "tbody",
    "td",
    "th",
    "thead",
    "tr",
    "ul",
  ],
  allowedAttributes: {
    a: ["href", "rel"],
    td: ["colspan", "rowspan"],
    th: ["colspan", "rowspan"],
  },
  allowedSchemes: [],
  allowProtocolRelative: false,
  transformTags: {
    a: (_tagName, attribs) => {
      const href = attribs.href?.trim();
      const safeAttribs: Record<string, string> = {};

      if (href && isSafeRelativeHref(href)) {
        safeAttribs.href = href;
        safeAttribs.rel = "noopener noreferrer";
      }

      return {
        tagName: "a",
        attribs: safeAttribs,
      };
    },
  },
};

export function sanitizeContractHtml(html: string): string {
  return sanitizeHtml(html, CONTRACT_SANITIZE_OPTIONS);
}

export function hasHtmlContent<T extends { html_content?: string | null }>(
  document: T | null | undefined,
): document is T & { html_content: string } {
  return typeof document?.html_content === "string" && document.html_content.trim().length > 0;
}

/**
 * Full-page HTML (DOCTYPE / root html) cannot be edited faithfully in TipTap; use a source editor instead.
 */
export function isFullHtmlDocument(html: string): boolean {
  const t = html.trimStart();
  return /^<!DOCTYPE/i.test(t) || /^<\s*html[\s>]/i.test(t);
}

/**
 * Removes the printable signature placeholder block from contract HTML before PDF text extraction.
 * The signed PDF adds legal name, drawn signature, and date in a fixed footer region instead.
 */
export function stripSignatureSectionHtml(html: string): string {
  const openRe = /<div[^>]*\bsignature-section\b[^>]*>/i;
  const m = openRe.exec(html);
  if (!m) {
    return html;
  }
  const start = m.index;
  let depth = 1;
  let i = start + m[0].length;
  const divOpenRe = /<div\b[^>]*>/gi;
  const divCloseRe = /<\/div>/gi;
  while (i < html.length && depth > 0) {
    divOpenRe.lastIndex = i;
    divCloseRe.lastIndex = i;
    const nextOpenMatch = divOpenRe.exec(html);
    const nextCloseMatch = divCloseRe.exec(html);
    const nextOpen = nextOpenMatch?.index ?? -1;
    const nextClose = nextCloseMatch?.index ?? -1;
    const nextOpenLength = nextOpenMatch?.[0].length ?? 4;
    const nextCloseLength = nextCloseMatch?.[0].length ?? 6;
    if (nextClose === -1) {
      return html;
    }
    const openFirst = nextOpen !== -1 && nextOpen < nextClose;
    if (openFirst) {
      depth++;
      i = nextOpen + nextOpenLength;
    } else {
      depth--;
      i = nextClose + nextCloseLength;
    }
  }
  return html.slice(0, start) + html.slice(i);
}

export function getCurrentDateInputValue(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function isSafeRelativeHref(href: string): boolean {
  if (href.startsWith("//")) {
    return false;
  }

  return SAFE_RELATIVE_HREF_PREFIXES.some((prefix) => href.startsWith(prefix));
}
