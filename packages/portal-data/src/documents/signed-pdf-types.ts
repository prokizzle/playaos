import type { WaiverContent } from "../waivers/types";

export interface SignedPdfDocument {
  id: string;
  orgId: string;
  source: "generated" | "uploaded";
  /** Path inside the 'documents' bucket. Required when source='uploaded'. */
  filePath: string | null;
  /** Required when source='generated'. */
  content: WaiverContent | null;
  /**
   * The document's year, used for {{eventYear}} so the signed copy matches the member preview of an
   * event-scoped document. Omitted: the org's active camp year.
   */
  year?: number | null;
}

export interface SignedPdfSignature {
  id: string;
  signerName: string;
  signedAt: string;
  ipAddress: string | null;
  signatureType: "checkbox" | "drawn" | "typed";
  /** Path inside the 'signature-images' bucket. PNG. Optional for typed/checkbox signatures. */
  signatureImagePath?: string;
}

export interface BuildSignedPdfInput {
  document: SignedPdfDocument;
  signature: SignedPdfSignature;
}

export interface BuildSignedPdfResult {
  /** Path inside the 'signed-pdfs' bucket. */
  pdfPath: string;
}
