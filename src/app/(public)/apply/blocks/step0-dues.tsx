"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { CreditCard } from "lucide-react";

import { RichText } from "@/components/storyblok-richtext";
import {
  APPLY_STEP0_DEFAULTS,
  type ApplyStep0Blok,
  blokText,
  replaceDuesTemplateVars,
} from "@/lib/storyblok/apply-step0";
import { blokRichText } from "@/lib/storyblok/richtext";

export function Step0Dues({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.dues.title);
  const rawBodyHtml = blokRichText(blok, "body", APPLY_STEP0_DEFAULTS.dues.body);
  const bodyHtml = replaceDuesTemplateVars(rawBodyHtml);
  const scholarshipHtml = blokRichText(blok, "scholarship_note", APPLY_STEP0_DEFAULTS.dues.scholarship_note);

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 p-4" {...storyblokEditable(blok as SbBlokData)}>
      <h3 className="mb-3 flex items-center gap-2 font-semibold">
        <CreditCard className="h-5 w-5 text-primary" />
        {title}
      </h3>
      <RichText html={bodyHtml} className="text-base-content/80 text-sm" />
      <RichText html={scholarshipHtml} className="mt-2 text-base-content/60 text-sm" />
    </div>
  );
}
