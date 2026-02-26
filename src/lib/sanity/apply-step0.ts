/**
 * Apply step 0 (Before You Apply) types, defaults, and helpers.
 * Fetch is in apply.ts.
 */

import { DUES_INFO, formatCurrency, SHIFT_EXPECTATIONS } from "@/lib/content";

export const APPLY_STEP0_BLOCK_NAMES = {
  hero: "apply_step0_hero",
  what_we_do: "apply_step0_what_we_do",
  commitments: "apply_step0_commitments",
  requirement: "apply_step0_requirement",
  dues: "apply_step0_dues",
  warning: "apply_step0_warning",
  acknowledgment: "apply_step0_acknowledgment",
} as const;

export interface ApplyStep0Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface RequirementEntry {
  name: string;
  description: string;
  _uid?: string;
}

export function getRequirements(blok: ApplyStep0Blok): RequirementEntry[] {
  const raw = blok.requirements;
  if (Array.isArray(raw) && raw.length > 0) {
    const first = raw[0] as ApplyStep0Blok | undefined;
    if (first && typeof first === "object" && "component" in first && first._uid) {
      return raw.map((entry) => {
        const b = entry as ApplyStep0Blok;
        return {
          name: ((b.name as string) ?? "").trim(),
          description: ((b.description as string) ?? "").trim(),
          _uid: b._uid,
        };
      });
    }
  }
  return SHIFT_EXPECTATIONS.requirements.map((r) => ({
    name: r.name,
    description: r.description,
  }));
}

export function replaceDuesTemplateVars(text: string): string {
  return text
    .replace(/\{\{min\}\}/g, formatCurrency(DUES_INFO.minAmount))
    .replace(/\{\{max\}\}/g, formatCurrency(DUES_INFO.maxAmount));
}

export interface ApplyStep0Story {
  id: number;
  content: {
    sections?: ApplyStep0Blok[];
    [key: string]: unknown;
  };
}

export const APPLY_STEP0_DEFAULTS = {
  hero: {
    title: "Before You Apply",
    subtitle: "Please read and acknowledge the following expectations before starting your application.",
  },
  what_we_do: {
    title: "What We Do",
    body: "We're a participatory camp — everyone contributes to make the magic happen.",
  },
  commitments: {
    title: "Your Commitments",
    summary: SHIFT_EXPECTATIONS.summary,
  },
  dues: {
    title: "Camp Dues",
    body: `Camp dues are sliding scale from ${formatCurrency(DUES_INFO.minAmount)} to ${formatCurrency(DUES_INFO.maxAmount)} per person. This covers power, water, meals, and all camp infrastructure.`,
    scholarship_note:
      "Pay what you honestly can — if everyone does, it evens out. Scholarships are available if the base amount is out of reach.",
  },
  warning: {
    title: "Self-Reliance Expected",
    body: "We are looking for self-reliant campers who are excited to participate. If you are a first-time burner, please be prepared to discuss your preparation plans during the interview.",
  },
  acknowledgment: {
    label: "I understand the expectations",
    description:
      "I have read and understand the shift requirements, camp dues, and participation expectations. I'm excited to be part of a participatory camp!",
    ready_message: "Ready to continue to the application!",
  },
} as const;

export function blokText(blok: ApplyStep0Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
