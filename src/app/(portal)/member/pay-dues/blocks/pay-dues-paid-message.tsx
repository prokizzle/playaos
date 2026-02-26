"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { CheckCircle } from "lucide-react";

import type { DuesTierInfo } from "@/lib/content";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";

const DEFAULT_PREFIX = "Your camp dues are paid";
const DEFAULT_SUFFIX = ". Thank you!";

interface PayDuesPaidMessageProps {
  blok: PayDuesBlok;
  selectedTier: DuesTierInfo | null;
}

export function PayDuesPaidMessage({ blok, selectedTier }: PayDuesPaidMessageProps) {
  const prefix = (blok.prefix as string | undefined)?.trim() || DEFAULT_PREFIX;
  const suffix = (blok.suffix as string | undefined)?.trim() || DEFAULT_SUFFIX;

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="alert alert-success">
      <CheckCircle className="h-5 w-5" />
      <span>
        {prefix}
        {selectedTier ? ` (${selectedTier.name} tier)` : ""}
        {suffix}
      </span>
    </div>
  );
}
