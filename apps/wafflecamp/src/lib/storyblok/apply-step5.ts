/**
 * Storyblok content for the Apply Step 5 (About You) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STEP5_BLOCK_NAMES = {
  about: "apply_step5_about",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplyStep5Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStep5Story {
  id: number;
  content: {
    sections?: ApplyStep5Blok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STEP5_DEFAULTS = {
  about: {
    header_emoji: "\u{2728}",
    title: "Tell us about yourself",
    subtitle: "Our team reads every application. This helps us get to know you.",
    why_bm_label: "Why Burning Man?",
    why_bm_helper: "What draws you to the playa? First-timer excitement or veteran perspective welcome.",
    why_bm_placeholder: "e.g., I've always wanted to experience the art and community...",
    what_bring_label: "What will you bring to Waffles & House?",
    what_bring_helper: "Skills, energy, ideas\u2014whatever makes you you.",
    what_bring_placeholder: "e.g., I'm a great cook, love meeting new people, and can DJ...",
    error_message: "Please fill out both fields (a few sentences each)",
    principles_text: "I have read the {link} and I agree to participate.",
    principles_link_text: "10 Principles of Burning Man",
    principles_url: "https://burningman.org/about/10-principles/",
  },
} as const;

// ---------------------------------------------------------------------------
// Exported getter — returns defaults directly
// ---------------------------------------------------------------------------

export async function getApplyStep5Story(_version: "draft" | "published"): Promise<ApplyStep5Story | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep5Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
