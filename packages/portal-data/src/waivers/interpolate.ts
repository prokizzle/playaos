import { interpolateDocument, interpolateString } from "@prokizzle/signable";

import type { WaiverContent } from "./types";

export interface WaiverVars {
  campName: string;
  eventYear: number | string;
}

// Mustache-style placeholders, filled by @prokizzle/signable (ADR-140). Only these two keys are
// passed, so any other {{placeholder}} stays as written. The AI builder is told to use only these
// two (see apps/portal/src/lib/waivers/system-prompt.ts).
function values(vars: WaiverVars) {
  return { campName: vars.campName, eventYear: vars.eventYear };
}

export function interpolateWaiverString(text: string, vars: WaiverVars): string {
  return interpolateString(text, values(vars));
}

// Pure + client-safe: returns a copy of the waiver content with placeholders in
// the title and every section heading/body replaced. Generic so it accepts both
// a full WaiverContent and the title/sections subset the PDF generator uses;
// extra fields (effectiveDate, orgFields) pass through untouched.
export function interpolateWaiverContent<T extends Pick<WaiverContent, "title" | "sections">>(
  content: T,
  vars: WaiverVars,
): T {
  return interpolateDocument(content, values(vars));
}
