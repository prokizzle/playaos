import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

/** A document shaped for the DocumentList component. */
export interface MemberDocument {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  content: WaiverContent | null;
  is_signed: boolean;
  signed_at: string | null;
  requires_esignature: boolean;
  signed_pdf_path: string | null;
  /** The year the document's waiver placeholders render in, as on its signed PDF. */
  waiver_year?: number;
}

/** Past-year resource documents grouped by year (read-only, no signatures). */
export interface PastYearGroup {
  year: number;
  documents: { id: string; name: string; description: string | null; file_path: string | null }[];
}

/** Everything the member documents page needs to render DocumentList. */
export interface MemberDocumentsData {
  requiredDocuments: MemberDocument[];
  resourceDocuments: MemberDocument[];
  pastYearGroups: PastYearGroup[];
  signerName: string;
  /** The rendered scope's year, returned so callers can reuse it without re-querying. */
  year: number;
}
