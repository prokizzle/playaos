import type { Metadata } from "next";
import { LegalPage } from "../_components/LegalPage";
import { privacyMarkdown } from "../../lib/legal/privacy";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Black Rock City Pickleball Club collects, uses, and protects information submitted through the site.",
  alternates: {
    canonical: "/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy Policy"
      lastUpdated="2026-05-14"
      markdown={privacyMarkdown}
    />
  );
}
