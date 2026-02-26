/**
 * Rich text / HTML from Sanity (string fields).
 * Replaces Storyblok blokRichText for CMS content.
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
 * Get HTML string from a blok/record field. Sanity stores plain strings.
 * Returns fallback wrapped in <p> when empty.
 */
export function richTextToHtml(
  blok: Record<string, unknown> | null | undefined,
  field: string,
  fallback: string,
): string {
  const val = blok?.[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return `<p>${escapeHtml(fallback)}</p>`;
}

/** Alias for compatibility when replacing Storyblok; same signature as blokRichText. */
export function blokRichText(
  blok: Record<string, unknown>,
  field: string,
  fallback: string,
): string {
  return richTextToHtml(blok, field, fallback);
}
