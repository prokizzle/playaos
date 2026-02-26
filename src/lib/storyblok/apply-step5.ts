/**
 * Storyblok content for the Apply Step 5 (About You) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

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
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-step-5";

async function fetchApplyStep5Story(version: "draft" | "published"): Promise<ApplyStep5Story | null> {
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
      content: story.content as ApplyStep5Story["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplyStep5Story", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplyStep5Story = unstable_cache(() => fetchApplyStep5Story("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getApplyStep5Story(version: "draft" | "published"): Promise<ApplyStep5Story | null> {
  if (version === "draft") return fetchApplyStep5Story("draft");
  return getCachedApplyStep5Story();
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
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep5Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
