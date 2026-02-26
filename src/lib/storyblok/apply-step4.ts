/**
 * Storyblok content for the Apply Step 4 (Build & Strike) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STEP4_BLOCK_NAMES = {
  participation: "apply_step4_participation",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplyStep4Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStep4Story {
  id: number;
  content: {
    sections?: ApplyStep4Blok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-step-4";

async function fetchApplyStep4Story(version: "draft" | "published"): Promise<ApplyStep4Story | null> {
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
      content: story.content as ApplyStep4Story["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplyStep4Story", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplyStep4Story = unstable_cache(() => fetchApplyStep4Story("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getApplyStep4Story(version: "draft" | "published"): Promise<ApplyStep4Story | null> {
  if (version === "draft") return fetchApplyStep4Story("draft");
  return getCachedApplyStep4Story();
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STEP4_DEFAULTS = {
  participation: {
    header_emoji: "\u{1F6E0}\u{FE0F}",
    title: "Build & Strike",
    subtitle: "Help us build and break down camp",
    build_label: "Can you help with build week?",
    build_helper: "If yes, we'll ask about your skills",
    build_yes: "Yes",
    build_no: "No",
    build_skills_label: "What skills can you contribute?",
    build_skills_placeholder: "e.g., I'm good with power tools, cooking, organizing...",
    strike_label: "Can you help with strike/cleanup?",
    strike_helper: "If yes, we'll ask how you can help",
    strike_yes: "Yes",
    strike_no: "No",
    strike_help_label: "How can you help with cleanup?",
    strike_help_placeholder: "e.g., I'm good at packing, cleaning, heavy lifting...",
  },
} as const;

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep4Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
