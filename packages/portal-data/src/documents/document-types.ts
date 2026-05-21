export const SIGNABLE_DOCUMENT_TYPES = ["required", "waiver"] as const;

export function isSignableDocumentType(documentType: string): boolean {
  return SIGNABLE_DOCUMENT_TYPES.includes(documentType as (typeof SIGNABLE_DOCUMENT_TYPES)[number]);
}
