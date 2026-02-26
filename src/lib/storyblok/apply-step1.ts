/**
 * Storyblok content for the Apply Step 1 (Contact Info) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STEP1_BLOCK_NAMES = {
  contact: "apply_step1_contact",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplyStep1Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStep1Story {
  id: number;
  content: {
    sections?: ApplyStep1Blok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-step-1";

async function fetchApplyStep1Story(version: "draft" | "published"): Promise<ApplyStep1Story | null> {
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
      content: story.content as ApplyStep1Story["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplyStep1Story", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplyStep1Story = unstable_cache(() => fetchApplyStep1Story("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getApplyStep1Story(version: "draft" | "published"): Promise<ApplyStep1Story | null> {
  if (version === "draft") return fetchApplyStep1Story("draft");
  return getCachedApplyStep1Story();
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STEP1_DEFAULTS = {
  contact: {
    header_emoji: "\u{1F4CB}",
    title: "Let's start with your info",
    subtitle: "We just need a few basics to get started",
    first_name_label: "First Name",
    last_name_label: "Last Name",
    email_label: "Email",
    email_helper: "This is the email you used to sign in",
    phone_label: "Phone",
    phone_placeholder: "(555) 123-4567",
    birthday_label: "Birthday",
    birthday_helper: "So we can give you a birthday shout-out!",
    hometown_label: "Where are you from?",
    hometown_placeholder: "e.g., Los Angeles, CA",
    socials_label: "Social Media",
    socials_placeholder: "Instagram, Twitter/X, TikTok, etc.",
  },
} as const;

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep1Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
