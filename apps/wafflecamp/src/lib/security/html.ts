import sanitizeHtml from "sanitize-html";

const RICH_TEXT_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "a"],
  allowedAttributes: {
    a: ["href", "rel", "target"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowProtocolRelative: false,
  transformTags: {
    a: (_tagName, attribs) => {
      const href = attribs.href?.trim();
      const safeAttribs: Record<string, string> = {};

      if (!href || !isSafeRichTextHref(href)) {
        return { tagName: "a", attribs: safeAttribs };
      }

      safeAttribs.href = href;

      if (shouldOpenRichTextHrefInNewTab(href)) {
        safeAttribs.rel = "noopener noreferrer";
        safeAttribs.target = "_blank";
      }

      return {
        tagName: "a",
        attribs: safeAttribs,
      };
    },
  },
};

/**
 * Serializes JSON-LD for a `<script type="application/ld+json">` tag.
 *
 * Example:
 * `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: getJsonLdScriptHtml(schema) }} />`
 */
export function getJsonLdScriptHtml(data: unknown): string {
  return getInlineScriptJson(data);
}

/**
 * Runs JSON.stringify and escapes characters that are unsafe inside inline scripts.
 *
 * U+2028 and U+2029 are escaped because JavaScript treats them as line terminators,
 * which can break inline script parsing in older runtimes.
 */
export function getInlineScriptJson(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function sanitizeRichTextHtml(html: string): string {
  return sanitizeHtml(html, RICH_TEXT_SANITIZE_OPTIONS);
}

function isSafeRichTextHref(href: string): boolean {
  if (href.startsWith("//")) {
    return false;
  }

  if (
    href.startsWith("/") ||
    href.startsWith("./") ||
    href.startsWith("../") ||
    href.startsWith("#") ||
    href.startsWith("?")
  ) {
    return true;
  }

  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol);
  } catch {
    return false;
  }
}

function shouldOpenRichTextHrefInNewTab(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
