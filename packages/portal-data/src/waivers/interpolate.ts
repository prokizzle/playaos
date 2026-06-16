import type { WaiverContent } from "./types";

export interface WaiverVars {
  campName: string;
  eventYear: number | string;
}

// Mustache-style placeholders supported in waiver text. Tolerant of inner
// whitespace ({{campName}} or {{ campName }}). Kept narrow on purpose — the AI
// builder is instructed to use only these two (see lib/waivers/system-prompt.ts).
const PLACEHOLDER = /\{\{\s*(campName|eventYear)\s*\}\}/g;

export function interpolateWaiverString(text: string, vars: WaiverVars): string {
  return text.replace(PLACEHOLDER, (_match, key: string) =>
    key === "campName" ? vars.campName : String(vars.eventYear),
  );
}

// Pure + client-safe: returns a copy of the waiver content with placeholders in
// the title and every section heading/body replaced. Generic so it accepts both
// a full WaiverContent and the title/sections subset the PDF generator uses;
// extra fields (effectiveDate, orgFields) pass through untouched.
export function interpolateWaiverContent<T extends Pick<WaiverContent, "title" | "sections">>(
  content: T,
  vars: WaiverVars,
): T {
  return {
    ...content,
    title: interpolateWaiverString(content.title, vars),
    sections: content.sections.map((section) => ({
      ...section,
      heading: interpolateWaiverString(section.heading, vars),
      body: interpolateWaiverString(section.body, vars),
    })),
  };
}
