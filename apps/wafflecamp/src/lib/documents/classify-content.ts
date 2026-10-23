import { isExternalUrl } from "@/lib/documents/external-url";
import type { DocumentContent } from "@/types/documents";

interface ContentFields {
  readonly html_content?: string | null;
  readonly file_path?: string | null;
  readonly external_url?: string | null;
}

/**
 * Classifies a document's content storage kind.
 * Priority: html > file > external > none.
 */
export function classifyContent(fields: ContentFields): DocumentContent {
  const html = fields.html_content;
  if (typeof html === "string" && html.trim().length > 0) {
    return { kind: "html", htmlContent: html };
  }

  const filePath = fields.file_path;
  if (filePath) {
    return { kind: "file", filePath };
  }

  if (isExternalUrl(fields.external_url)) {
    return { kind: "external", externalUrl: fields.external_url };
  }

  return { kind: "none" };
}
