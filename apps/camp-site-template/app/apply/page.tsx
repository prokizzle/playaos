import { PageHeader } from "@playaos/ui-kit";
import type { Metadata } from "next";

import { ConfigureNotice } from "@/components/configure-notice";
import { readCampKey, readSiteConfig } from "@/lib/config";

import { ApplyEmbed } from "./apply-embed";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Apply" };

export default function ApplyPage() {
  const campKey = readCampKey();
  const site = readSiteConfig();
  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader
        title={`Apply to ${site.campName}`}
        subtitle="Tell us a little about yourself. Camp leads read every application and reply by email."
      />
      {campKey ? (
        <ApplyEmbed campKey={campKey} />
      ) : (
        <ConfigureNotice feature="The apply form" missing={["NEXT_PUBLIC_PLAYAOS_CAMP_KEY"]} />
      )}
    </div>
  );
}
