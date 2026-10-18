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
