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
  documents: {
    id: string;
    name: string;
    description: string | null;
    file_path: string | null;
    /** A link-only resource's URL, opened in a new tab when it is http(s); null otherwise. */
    external_url: string | null;
    /** The body of a content-only resource, previewed read-only; null for a file. */
    content: WaiverContent | null;
    /** The past event the resource belongs to; null for an annual resource. Sections key on it. */
    event_id: string | null;
    /** That event's name, a label only: two events of a year may share one. */
    event_name: string | null;
  }[];
}
