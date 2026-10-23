import type { Tables } from "./database";

export type DocumentRow = Tables<"documents">;
export type SignatureRow = Tables<"document_signatures">;

export type DocumentContent =
  | { readonly kind: "html"; readonly htmlContent: string }
  | { readonly kind: "file"; readonly filePath: string }
  | { readonly kind: "external"; readonly externalUrl: string }
  | { readonly kind: "none" };

export type DocumentContentKind = DocumentContent["kind"];

export interface DocumentSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly documentType: string;
  readonly deadline: string | null;
  readonly isActive: boolean;
  readonly content: DocumentContent;
  readonly signedCount: number;
  readonly totalMembers: number;
}

export interface MemberDocument {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly documentType: string;
  readonly deadline: string | null;
  readonly content: DocumentContent;
  readonly isSigned: boolean;
  readonly signedAt: string | null;
}

export interface SignatureRecord {
  readonly id: string;
  readonly documentId: string;
  readonly documentName: string;
  readonly memberName: string;
  readonly memberEmail: string;
  readonly signedAt: string;
  readonly signedPdfPath: string | null;
  readonly signatureImagePath: string | null;
  readonly legalName: string | null;
}

// ---------------------------------------------------------------------------
// Contract sections
// ---------------------------------------------------------------------------

export type ContractSectionRow = Tables<"contract_sections">;

export interface ContractSection {
  readonly id: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly sortOrder: number;
}

// ---------------------------------------------------------------------------
// Letterhead / template config (from app_config)
// ---------------------------------------------------------------------------

export interface LetterheadConfig {
  readonly campName: string;
  readonly legalEntity: string;
  readonly logoUrl: string | null;
  readonly addressLines: string[];
  readonly footerText: string | null;
}

export interface GoogleDriveItem {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly modifiedTime: string;
  readonly webViewLink: string;
  readonly isFolder: boolean;
}
