export interface SignDocumentRequest {
  documentId: string;
  signatureDataUrl: string;
  legalName: string;
  /** The `eventId` the documents list returned (null signs annual). Omitted, the server uses its own scope. */
  eventId?: string | null;
}

export interface SignDocumentResponse {
  success: boolean;
  signatureId: string;
  signedPdfPath?: string | null;
}
