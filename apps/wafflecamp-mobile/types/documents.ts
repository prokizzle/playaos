export type DocumentType = 'agreement' | 'waiver' | 'policy' | 'form' | 'reference' | 'other';

export type DocumentStatus = 'pending' | 'signed' | 'expired' | 'not_applicable';

export interface Document {
  id: string;
  title: string;
  description?: string;
  type: DocumentType;
  status: DocumentStatus;
  url?: string;
  signedAt?: string;
  dueDate?: string;
  isRequired: boolean;
  documensoTemplateId?: string;
  /** Storage path for signed download URL preview (not a public URL). */
  filePath?: string | null;
  /** External document URL (opens in browser). */
  externalUrl?: string | null;
  /** HTML content for inline preview. */
  htmlContent?: string | null;
  /** Signature record ID (present when document is signed). */
  signatureId: string | null;
  /** Storage path for the signed PDF (used to fetch download URL). */
  signedPdfPath: string | null;
}

export interface DocumentsResponse {
  documents: Document[];
  unsignedCount: number;
}

export interface SigningURLResponse {
  signingUrl: string;
}

export function requiresSignature(type: DocumentType): boolean {
  return type === 'agreement' || type === 'waiver' || type === 'form';
}
