import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

export interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  content?: WaiverContent | null;
  is_signed: boolean;
  signed_at: string | null;
  requires_esignature?: boolean;
  /** The signature this row shows as signed; the viewer opens its PDF. */
  signature_id?: string | null;
  signed_pdf_path?: string | null;
  /**
   * The year this document's waiver placeholders render in: its stamped year, else its event's
   * comparison year (documentWaiverScope). Absent, the list's `vars` year applies.
   */
  waiver_year?: number;
  /** When the member signed this document outside the rendered event; it needs a re-sign there. */
  prior_signed_at?: string | null;
  /** Why the member cannot sign this document in the rendered event; shown instead of a sign action. */
  sign_unavailable_reason?: string | null;
}

export interface PastYearGroup {
  year: number;
  documents: { id: string; name: string; description: string | null; file_path: string | null }[];
}
