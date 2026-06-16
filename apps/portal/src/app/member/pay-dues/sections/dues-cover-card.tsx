import type { DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { Card } from "@playaos/ui-kit";

import { DuesPerkIcon } from "@/components/payments/dues-perk-icons";
import { RichText } from "@/components/richtext-html";

import { duesCoverIntroHtml, duesCoverTitle } from "../copy";
import { DuesCoverItem } from "./dues-cover-item";

export function DuesCoverCard({ perks }: { perks: DuesPerk[] }) {
  return (
    <Card title={duesCoverTitle}>
      <RichText html={duesCoverIntroHtml} className="text-base-content/60 text-sm" />
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {perks.map((perk, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static read-only perk list, no runtime reorder
          <DuesCoverItem key={`${perk.label}-${i}`} icon={<DuesPerkIcon name={perk.icon} />} label={perk.label} />
        ))}
      </div>
    </Card>
  );
}
