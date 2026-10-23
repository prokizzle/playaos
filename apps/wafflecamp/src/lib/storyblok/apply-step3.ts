/**
 * Storyblok content for the Apply Step 3 (Logistics) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STEP3_BLOCK_NAMES = {
  logistics: "apply_step3_logistics",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplyStep3Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStep3Story {
  id: number;
  content: {
    sections?: ApplyStep3Blok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STEP3_DEFAULTS = {
  logistics: {
    header_emoji: "\u{1F3D5}\u{FE0F}",
    title: "Camp logistics",
    subtitle: "How you'll be camping with us",
    shelter_type_label: "Shelter Type",
    shelter_joining_rv: "I'm joining an existing RV/Trailer",
    shelter_bringing_rv: "I'm bringing an RV/Trailer",
    shelter_shiftpod_tent: "Shiftpod / Tent",
    shelter_car: "Car",
    shelter_truck: "Truck",
    shelter_van: "Van",
    shelter_unsure: "Unsure / Don't know yet",
    shelter_mates_label: "Who's sharing your shelter?",
    shelter_mates_placeholder: "List the names of people sharing your shelter...",
    ticket_status_label: "Ticket Status",
    ticket_looking: "I'm looking for a ticket",
    ticket_have: "I have a ticket and I'm ready!",
    ticket_looking_message:
      "We sometimes have access to tickets for committed members. Being accepted to camp doesn't guarantee a ticket, but we'll do our best to help.",
  },
} as const;

// ---------------------------------------------------------------------------
// Exported getter — returns defaults directly
// ---------------------------------------------------------------------------

export async function getApplyStep3Story(_version: "draft" | "published"): Promise<ApplyStep3Story | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep3Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
