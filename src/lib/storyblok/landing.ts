/**
 * Storyblok content for the Landing Page (/ when logged out).
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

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
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "landing";

async function fetchLandingStory(version: "draft" | "published"): Promise<LandingStory | null> {
  const token = process.env.NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN;
  if (!token) return null;

  try {
    const { getStoryblokApi } = await import("@/lib/storyblok");
    const api = getStoryblokApi();
    const { data } = await api.get(`cdn/stories/${STORY_SLUG}`, {
      version,
      cv: version === "draft" ? Date.now() : undefined,
    });
    const story = data?.story;
    if (!story?.content) return null;
    return {
      id: story.id,
      content: story.content as LandingStory["content"],
    };
  } catch (err) {
    logError(err, { action: "getLandingStory", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedLandingStory = unstable_cache(() => fetchLandingStory("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getLandingStory(version: "draft" | "published"): Promise<LandingStory | null> {
  if (version === "draft") return fetchLandingStory("draft");
  return getCachedLandingStory();
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

import { getCampBranding } from "@/config/camp";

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
    perks: ["Community meals and shared resources", "Power, water, showers & shade structures", "Shared spaces and events"],
    apply_button_text: "Apply to Join",
    login_button_text: "Member Login",
    status_text: "Already applied?",
    status_link_text: "Check your application status",
  },
} as const;

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: LandingBlok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
