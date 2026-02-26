/**
 * Storyblok content for the Apply Step 3 (Logistics) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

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
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-step-3";

async function fetchApplyStep3Story(version: "draft" | "published"): Promise<ApplyStep3Story | null> {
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
      content: story.content as ApplyStep3Story["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplyStep3Story", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplyStep3Story = unstable_cache(() => fetchApplyStep3Story("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getApplyStep3Story(version: "draft" | "published"): Promise<ApplyStep3Story | null> {
  if (version === "draft") return fetchApplyStep3Story("draft");
  return getCachedApplyStep3Story();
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
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStep3Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
