export interface PendingDocument {
  id: string;
  name: string;
}

interface DocLite {
  id: string;
  name: string;
}
interface SignatureLite {
  documentId: string;
}

/**
 * Compute pending document list + signed/total counts from the raw rows.
 * Pure — same inputs, same output.
 */
export function mapPendingDocuments(
  allRequired: DocLite[],
  signed: SignatureLite[],
): { pendingDocuments: PendingDocument[]; signedCount: number; totalDocs: number } {
  const signedIds = new Set(signed.map((s) => s.documentId));
  const pendingDocuments = allRequired.filter((d) => !signedIds.has(d.id)).map((d) => ({ id: d.id, name: d.name }));
  return {
    pendingDocuments,
    signedCount: allRequired.length - pendingDocuments.length,
    totalDocs: allRequired.length,
  };
}
