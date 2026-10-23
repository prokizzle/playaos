/**
 * Storyblok content for the Landing Page (/ when logged out).
 * All fields are optional; app falls back to in-code defaults when empty.
 */

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const LANDING_BLOCK_NAMES = {
  hero: "landing_hero",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface LandingBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface LandingStory {
  id: number;
  content: {
    sections?: LandingBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const LANDING_DEFAULTS = {
  hero: {
    title: "Waffles & House",
    subtitle: "A Burning Man Theme Camp",
    description:
      "We're a ~100 person participatory community serving unlimited waffles, house music, and good vibes on the playa.",
    perks: [
      "Unlimited waffles + daily dinner service",
      "Power, water, showers & shade structures",
      "Dance floor with house music",
    ],
    apply_button_text: "Apply to Join",
    login_button_text: "Member Login",
    status_text: "Already applied?",
    status_link_text: "Check your application status",
  },
} as const;

// ---------------------------------------------------------------------------
// Exported getter — returns null (callers fall back to *_DEFAULTS)
// ---------------------------------------------------------------------------

export async function getLandingStory(_version: "draft" | "published"): Promise<LandingStory | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: LandingBlok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
