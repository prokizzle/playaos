export interface SignDocumentRequest {
  documentId: string;
  signatureDataUrl: string;
  legalName: string;
}

export interface SignDocumentResponse {
  success: boolean;
  signatureId: string;
  signedPdfPath?: string | null;
}
