import { sanitizeDocumentHtml, stripSignatureSection } from "@prokizzle/signable";

// The sanitizer and the signature-block stripper live in @prokizzle/signable (ADR-140). These names
// stay so the many PlayaOS importers do not change.
export { isFullHtmlDocument } from "@prokizzle/signable";

export function sanitizeContractHtml(html: string): string {
  return sanitizeDocumentHtml(html);
}

export function hasHtmlContent<T extends { html_content?: string | null }>(
  document: T | null | undefined,
): document is T & { html_content: string } {
  return typeof document?.html_content === "string" && document.html_content.trim().length > 0;
}

/**
 * Removes the printable signature placeholder block from contract HTML before PDF text extraction.
 * The signed PDF adds legal name, drawn signature, and date in a fixed footer region instead.
 */
export function stripSignatureSectionHtml(html: string): string {
  return stripSignatureSection(html);
}

export function getCurrentDateInputValue(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}
