/**
 * Storyblok Richtext helpers.
 *
 * Handles both richtext document objects (post-migration) and plain strings
 * (legacy Textarea content) so the field type can be changed in Storyblok
 * without breaking existing published content.
 */

import { renderRichText } from "@storyblok/react";

/** Shape of a Storyblok richtext document (subset we care about for detection). */
interface RichTextDocument {
  type: string;
  content?: unknown[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isRichTextDocument(value: unknown): value is RichTextDocument {
  return typeof value === "object" && value !== null && "type" in value && "content" in value;
}

/**
 * Check whether a richtext document is effectively empty.
 * Storyblok sends `{ type: "doc", content: [{ type: "paragraph" }] }` for
 * an empty richtext field (a single paragraph with no text nodes).
 */
function isEmptyRichText(doc: RichTextDocument): boolean {
  if (!Array.isArray(doc.content) || doc.content.length === 0) return true;
  if (doc.content.length === 1) {
    const node = doc.content[0] as Record<string, unknown> | undefined;
    if (node && node.type === "paragraph" && !("content" in node)) return true;
  }
  return false;
}

/**
 * Extract a richtext or plain-text field from a Storyblok blok and return
 * an HTML string ready for `dangerouslySetInnerHTML`.
 *
 * Resolution order:
 * 1. If value is a richtext doc with content → `renderRichText()` → HTML
 * 2. If value is a non-empty string (legacy Textarea) → wrap in `<p>`
 * 3. Otherwise → wrap fallback in `<p>`
 */
export function blokRichText(blok: Record<string, unknown>, field: string, fallback: string): string {
  const val = blok[field];

  // Richtext document object
  if (isRichTextDocument(val)) {
    if (!isEmptyRichText(val)) {
      const html = renderRichText(val as Parameters<typeof renderRichText>[0]) as string;
      if (html) return html;
    }
    return `<p>${escapeHtml(fallback)}</p>`;
  }

  // Legacy plain string — escape to prevent XSS via dangerouslySetInnerHTML
  if (typeof val === "string" && val.trim()) {
    return `<p>${escapeHtml(val.trim())}</p>`;
  }

  return `<p>${escapeHtml(fallback)}</p>`;
}
