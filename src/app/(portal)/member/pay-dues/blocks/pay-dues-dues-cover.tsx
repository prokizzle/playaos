"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { RichText } from "@/components/storyblok-richtext";
import { type DuesCoverItemEntry, getDuesCoverItems, type PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

import { getDuesCoverIcon } from "./dues-cover-icons";

const DEFAULT_TITLE = "What Your Dues Cover";
const DEFAULT_INTRO = "Your contribution makes camp possible. Here's what we provide:";
const DEFAULT_ITEMS = [
  "Full Power Grid",
  "Heated Showers",
  "Porta Potties",
  "Camp Meals",
  "Waffle Supplies",
  "Sound System",
  "Chilly Kitchen",
  "Shade Structures",
  "W&H Swag",
  "Storage & Transport",
];

function DuesCoverItem({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg bg-base-200/50 p-3 text-center">
      <div className="text-primary">{icon}</div>
      <span className="text-xs">{label}</span>
    </div>
  );
}

export function PayDuesDuesCover({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const introHtml = blokRichText(blok, "intro", DEFAULT_INTRO);
  const entries = getDuesCoverItems(blok);
  const items: DuesCoverItemEntry[] =
    entries.length > 0 ? entries : DEFAULT_ITEMS.map((title): DuesCoverItemEntry => ({ title, icon: undefined }));

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">{title}</h2>
        <RichText html={introHtml} className="text-base-content/60 text-sm" />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {items.map((entry, i) => {
            const label = (entry.title || DEFAULT_ITEMS[i]) ?? "";
            const iconNode = getDuesCoverIcon(entry.icon, i);
            const key = entry._uid ?? `item-${i}`;
            return <DuesCoverItem key={key} icon={iconNode} label={label} />;
          })}
        </div>
      </div>
    </div>
  );
}
