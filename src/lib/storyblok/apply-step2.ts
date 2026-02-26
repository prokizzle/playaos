/**
 * Storyblok content for the Apply Step 2 (Connection) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STEP2_BLOCK_NAMES = {
  connection: "apply_step2_connection",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplyStep2Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStep2Story {
  id: number;
  content: {
    sections?: ApplyStep2Blok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-step-2";

async function fetchApplyStep2Story(version: "draft" | "published"): Promise<ApplyStep2Story | null> {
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
      content: story.content as ApplyStep2Story["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplyStep2Story", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplyStep2Story = unstable_cache(() => fetchApplyStep2Story("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getApplyStep2Story(version: "draft" | "published"): Promise<ApplyStep2Story | null> {
  if (version === "draft") return fetchApplyStep2Story("draft");
  return getCachedApplyStep2Story();
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STEP2_DEFAULTS = {
  connection: {
    header_emoji: "\u{1F517}",
    title: "Your connection to us",
    subtitle: "Tell us how you found Waffles & House",
    how_heard_label: "How did you hear about us?",
    how_heard_placeholder: "Tell us how you found out about Waffles & House...",
    burning_man_before_label: "Have you been to Burning Man before?",
    burning_man_before_yes: "Yes",
    burning_man_before_no: "No",
    burning_man_years_label: "Which years have you attended?",
    burning_man_years_placeholder: "e.g., 2019, 2022, 2023",
    first_timer_message: "Welcome! We love first-timers. Our camp will help you prepare for your first burn.",
  },
} as const;

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep2Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
