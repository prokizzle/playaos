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
  signed_pdf_path?: string | null;
  /**
   * The year this document's waiver placeholders render in: its stamped year, else its event's
   * comparison year (documentWaiverScope). Absent, the list's `vars` year applies.
   */
  waiver_year?: number;
}

export interface PastYearGroup {
  year: number;
  documents: { id: string; name: string; description: string | null; file_path: string | null }[];
}
