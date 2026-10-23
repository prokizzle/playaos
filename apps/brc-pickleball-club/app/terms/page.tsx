import type { Metadata } from "next";
import { LegalPage } from "../_components/LegalPage";
import { termsMarkdown } from "../../lib/legal/terms";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description:
    "Terms and conditions governing use of the Black Rock City Pickleball Club website.",
  alternates: {
    canonical: "/terms",
  },
};

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms & Conditions"
      lastUpdated="2026-05-14"
      markdown={termsMarkdown}
    />
  );
}
