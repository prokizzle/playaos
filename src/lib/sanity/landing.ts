/**
 * Sanity content for the Landing Page (/ when logged out).
 * Returns same shape as legacy Storyblok so pages/components can stay compatible.
 */

import { unstable_cache } from "next/cache";

import { getCampBranding } from "@/config/camp";
import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";

// ---------------------------------------------------------------------------
// Block names (match legacy LANDING_BLOCK_NAMES for component mapping)
// ---------------------------------------------------------------------------

export const LANDING_BLOCK_NAMES = {
  hero: "landing_hero",
} as const;

// ---------------------------------------------------------------------------
// Blok type (same as Storyblok for component compatibility)
// ---------------------------------------------------------------------------

export interface LandingBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type (same as Storyblok)
// ---------------------------------------------------------------------------

export interface LandingStory {
  id: number;
  content: {
    sections?: LandingBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// GROQ and fetch
// ---------------------------------------------------------------------------

const LANDING_QUERY = `*[_type == "landing"][0]{
  _id,
  hero {
    title,
    subtitle,
    description,
    perk_1,
    perk_2,
    perk_3,
    apply_button_text,
    login_button_text,
    status_text,
    status_link_text
  }
}`;

async function fetchLandingFromSanity(useDraft: boolean): Promise<LandingStory | null> {
  if (!isSanityConfigured()) return null;

  try {
    const client = getClient(useDraft);
    const doc = await client.fetch<{
      _id: string;
      hero: Record<string, string | null | undefined> | null;
    } | null>(LANDING_QUERY);

    if (!doc?.hero) return null;

    const h = doc.hero;
    const heroBlok: LandingBlok = {
      _uid: "hero",
      component: LANDING_BLOCK_NAMES.hero,
      title: h.title ?? undefined,
      subtitle: h.subtitle ?? undefined,
      description: h.description ?? undefined,
      perk_1: h.perk_1 ?? undefined,
      perk_2: h.perk_2 ?? undefined,
      perk_3: h.perk_3 ?? undefined,
      apply_button_text: h.apply_button_text ?? undefined,
      login_button_text: h.login_button_text ?? undefined,
      status_text: h.status_text ?? undefined,
      status_link_text: h.status_link_text ?? undefined,
    };

    return {
      id: 0,
      content: { sections: [heroBlok] },
    };
  } catch (err) {
    logError(err, { action: "getLandingStory", extra: { source: "sanity" } });
    return null;
  }
}

const getCachedLandingStory = unstable_cache(
  () => fetchLandingFromSanity(false),
  ["sanity", "landing"],
  { revalidate: 3600 },
);

export async function getLandingStory(version: "draft" | "published"): Promise<LandingStory | null> {
  if (version === "draft") return fetchLandingFromSanity(true);
  return getCachedLandingStory();
}

// ---------------------------------------------------------------------------
// Defaults (used when Sanity field is empty or CMS not configured)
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
// Field helper (same as Storyblok)
// ---------------------------------------------------------------------------

export function blokText(blok: LandingBlok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
