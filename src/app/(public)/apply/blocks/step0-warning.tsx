"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { AlertTriangle } from "lucide-react";

import { RichText } from "@/components/storyblok-richtext";
import { APPLY_STEP0_DEFAULTS, type ApplyStep0Blok, blokText } from "@/lib/storyblok/apply-step0";
import { blokRichText } from "@/lib/storyblok/richtext";

export function Step0Warning({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.warning.title);
  const bodyHtml = blokRichText(blok, "body", APPLY_STEP0_DEFAULTS.warning.body);

  return (
    <div className="rounded-lg border border-warning/30 bg-warning/10 p-4" {...storyblokEditable(blok as SbBlokData)}>
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <div>
          <h4 className="font-semibold text-warning-content">{title}</h4>
          <RichText html={bodyHtml} className="mt-1 text-sm text-warning-content/80" />
        </div>
      </div>
    </div>
  );
}
