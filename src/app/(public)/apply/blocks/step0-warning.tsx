"use client";

import { AlertTriangle } from "lucide-react";

import { RichText } from "@/components/richtext-html";
import { APPLY_STEP0_DEFAULTS, applyStep0BlokText as blokText, type ApplyStep0Blok } from "@/lib/sanity/apply";
import { blokRichText } from "@/lib/sanity/richtext";

export function Step0Warning({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.warning.title);
  const bodyHtml = blokRichText(blok, "body", APPLY_STEP0_DEFAULTS.warning.body);

  return (
    <div className="rounded-lg border border-warning/30 bg-warning/10 p-4" >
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
