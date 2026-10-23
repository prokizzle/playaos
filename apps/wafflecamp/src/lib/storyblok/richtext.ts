import { sanitizeRichTextHtml } from "@/lib/security/html";

/**
 * Richtext helpers.
 *
 * Handles plain strings and provides fallback HTML rendering.
 * The Storyblok SDK renderRichText path has been removed since
 * richtext documents are no longer fetched from Storyblok.
 */

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Extract a richtext or plain-text field from a blok record and return
 * an HTML string ready for `dangerouslySetInnerHTML`.
 *
 * Resolution order:
 * 1. If value is a non-empty string (legacy Textarea) -> wrap in `<p>`
 * 2. Otherwise -> use fallback (trusted HTML sanitized, untrusted escaped)
 */
export function blokRichText(
  blok: Record<string, unknown>,
  field: string,
  fallback: string,
  options?: { trusted?: boolean },
): string {
  const val = blok[field];

  if (typeof val === "string" && val.trim()) {
    // Legacy plain string -- escape to prevent XSS via dangerouslySetInnerHTML
    return `<p>${escapeHtml(val.trim())}</p>`;
  }

  // Fallback: if trusted (developer-authored HTML), sanitize allowed markup; otherwise escape.
  if (options?.trusted) return sanitizeRichTextHtml(fallback);
  return `<p>${escapeHtml(fallback)}</p>`;
}
