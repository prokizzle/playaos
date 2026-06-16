import { Card } from "@playaos/ui-kit";

import { RichText } from "@/components/richtext-html";

import { partnerBodyHtml, partnerTitle } from "../copy";

export function PartnerNoteCard() {
  return (
    <Card title={partnerTitle}>
      <RichText html={partnerBodyHtml} className="mt-1 text-base-content/60 text-sm" />
    </Card>
  );
}
