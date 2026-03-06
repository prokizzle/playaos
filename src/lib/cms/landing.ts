/**
 * Landing page content types, defaults, and helpers.
 * Sanity removed — all content is static/config-driven.
 */

import { getCampBranding } from "@/config/camp";

// ---------------------------------------------------------------------------
// Block names
// ---------------------------------------------------------------------------

export const LANDING_BLOCK_NAMES = {
  hero: "landing_hero",
} as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LandingBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface LandingStory {
  id: number;
  content: {
    sections?: LandingBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export function getLandingDefaults() {
  const camp = getCampBranding();
  return {
    hero: {
      title: camp.name,
      subtitle: "A Burning Man Theme Camp",
      description: `We're a participatory community on the playa. Join us!`,
      perks: [
        "Community meals and shared resources",
        "Power, water, showers & shade structures",
        "Shared spaces and events",
      ],
      apply_button_text: "Apply to Join",
      login_button_text: "Member Login",
      status_text: "Already applied?",
      status_link_text: "Check your application status",
    },
  };
}

/** Static fallback when getLandingDefaults() is not used (e.g. tests). */
export const LANDING_DEFAULTS = {
  hero: {
    title: "Camp",
    subtitle: "A Burning Man Theme Camp",
    description: "We're a participatory community on the playa. Join us!",
    perks: [
      "Community meals and shared resources",
      "Power, water, showers & shade structures",
      "Shared spaces and events",
    ],
    apply_button_text: "Apply to Join",
    login_button_text: "Member Login",
    status_text: "Already applied?",
    status_link_text: "Check your application status",
  },
} as const;

// ---------------------------------------------------------------------------
// Fetch (always returns null — no CMS connected)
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
