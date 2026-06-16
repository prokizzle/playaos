import { Card } from "@playaos/ui-kit";

import { RichText } from "@/components/richtext-html";

import { rvBodyHtml, rvTitle } from "../copy";

export function RvNoteCard() {
  return (
    <Card title={rvTitle}>
      <RichText html={rvBodyHtml} className="mt-1 text-base-content/60 text-sm" />
    </Card>
  );
}
