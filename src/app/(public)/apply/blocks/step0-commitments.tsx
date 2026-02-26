"use client";

import { type SbBlokData, storyblokEditable } from "@/lib/cms-compat";
import { CheckCircle, Utensils } from "lucide-react";

import { APPLY_STEP0_DEFAULTS, type ApplyStep0Blok, blokText, getRequirements } from "@/lib/storyblok/apply-step0";

export function Step0Commitments({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.commitments.title);
  const summary = blokText(blok, "summary", APPLY_STEP0_DEFAULTS.commitments.summary);
  const requirements = getRequirements(blok);

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 p-4" {...storyblokEditable(blok as SbBlokData)}>
      <h3 className="mb-3 flex items-center gap-2 font-semibold">
        <Utensils className="h-5 w-5 text-primary" />
        {title}
      </h3>
      <p className="mb-3 text-base-content/60 text-sm">{summary}</p>
      <ul className="space-y-2">
        {requirements.map((req) => (
          <li key={req._uid ?? req.name} className="flex items-start gap-2 text-sm">
            <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>
              <span className="font-medium">{req.name}</span>
              <span className="text-base-content/60"> — {req.description}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
