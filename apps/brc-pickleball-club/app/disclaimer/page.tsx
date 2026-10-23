import type { Metadata } from "next";
import { LegalPage } from "../_components/LegalPage";
import { disclaimerMarkdown } from "../../lib/legal/disclaimer";

export const metadata: Metadata = {
  title: "Disclaimer",
  description: "Disclaimer for the Black Rock City Pickleball Club website.",
  alternates: {
    canonical: "/disclaimer",
  },
};

export default function DisclaimerPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Disclaimer"
      lastUpdated="2026-05-14"
      markdown={disclaimerMarkdown}
    />
  );
}
