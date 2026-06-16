import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

import type { MemberDocument, PastYearGroup } from "./types";

/** Minimal shape of an active document row used for shaping. */
export interface ActiveDocumentRow {
  id: string;
  name: string;
  description: string | null;
  documentType: string;
  deadline: string | null;
  filePath: string | null;
  content?: unknown;
  requiresEsignature?: boolean | null;
  signedPdfPath?: string | null;
}

/** Minimal shape of a signature row used for shaping. */
export interface SignatureRow {
  documentId: string;
  signedAt: string | null;
}

/** Minimal shape of a past-year resource document row. */
export interface PastDocumentRow {
  id: string;
  name: string;
  description: string | null;
  filePath: string | null;
  year: number;
}

/**
 * Map active document rows to DocumentList items, joining signature data by
 * document id.
 */
export function toMemberDocuments(rows: ActiveDocumentRow[], signatures: SignatureRow[]): MemberDocument[] {
  const signaturesMap = new Map(signatures.map((s) => [s.documentId, s]));
  return rows.map((d) => {
    const signature = signaturesMap.get(d.id);
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      document_type: d.documentType,
      deadline: d.deadline,
      file_path: d.filePath,
      content: (d.content ?? null) as WaiverContent | null,
      is_signed: !!signature,
      signed_at: signature?.signedAt || null,
      requires_esignature: d.requiresEsignature ?? false,
      signed_pdf_path: d.signedPdfPath ?? null,
    };
  });
}

/** Documents that require a signature. */
export function selectRequiredDocuments(documents: MemberDocument[]): MemberDocument[] {
  return documents.filter((d) => isSignableDocumentType(d.document_type));
}

/** Current-year resource documents. */
export function selectResourceDocuments(documents: MemberDocument[]): MemberDocument[] {
  return documents.filter((d) => d.document_type === "resource");
}

/** Group past-year resource document rows by year, preserving input order. */
export function groupPastDocumentsByYear(rows: PastDocumentRow[]): PastYearGroup[] {
  const groups: PastYearGroup[] = [];
  for (const doc of rows) {
    let group = groups.find((g) => g.year === doc.year);
    if (!group) {
      group = { year: doc.year, documents: [] };
      groups.push(group);
    }
    group.documents.push({ id: doc.id, name: doc.name, description: doc.description, file_path: doc.filePath });
  }
  return groups;
}
