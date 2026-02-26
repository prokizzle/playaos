"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { PartyPopper } from "lucide-react";

import { RichText } from "@/components/storyblok-richtext";
import { APPLY_STEP0_DEFAULTS, type ApplyStep0Blok, blokText } from "@/lib/storyblok/apply-step0";
import { blokRichText } from "@/lib/storyblok/richtext";

export function Step0WhatWeDo({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.what_we_do.title);
  const bodyHtml = blokRichText(blok, "body", APPLY_STEP0_DEFAULTS.what_we_do.body);

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 p-4" {...storyblokEditable(blok as SbBlokData)}>
      <h3 className="mb-3 flex items-center gap-2 font-semibold">
        <PartyPopper className="h-5 w-5 text-primary" />
        {title}
      </h3>
      <RichText html={bodyHtml} className="text-base-content/80 text-sm" />
    </div>
  );
}
