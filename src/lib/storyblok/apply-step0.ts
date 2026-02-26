/**
 * Storyblok content for the Apply Step 0 (Before You Apply) page.
 * All fields are optional; app falls back to in-code defaults when empty.
 *
 * Block-based: story has content.sections (array of bloks).
 * Each blok has component, _editable, and type-specific fields.
 */

import { unstable_cache } from "next/cache";

import { DUES_INFO, formatCurrency, SHIFT_EXPECTATIONS } from "@/lib/content";
import { logError } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STEP0_BLOCK_NAMES = {
  hero: "apply_step0_hero",
  what_we_do: "apply_step0_what_we_do",
  commitments: "apply_step0_commitments",
  requirement: "apply_step0_requirement",
  dues: "apply_step0_dues",
  warning: "apply_step0_warning",
  acknowledgment: "apply_step0_acknowledgment",
} as const;

// ---------------------------------------------------------------------------
// Blok type (shared with pay-dues)
// ---------------------------------------------------------------------------

export interface ApplyStep0Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Requirement item
// ---------------------------------------------------------------------------

export interface RequirementEntry {
  name: string;
  description: string;
  _uid?: string;
}

/**
 * Extract commitment requirements from a commitments blok.
 * If requirements is an array of nested bloks, parse them.
 * Falls back to SHIFT_EXPECTATIONS.requirements from app constants.
 */
export function getRequirements(blok: ApplyStep0Blok): RequirementEntry[] {
  const raw = blok.requirements;
  if (Array.isArray(raw) && raw.length > 0) {
    const first = raw[0] as ApplyStep0Blok | undefined;
    if (first && typeof first === "object" && "component" in first && first._uid) {
      return raw.map((entry) => {
        const b = entry as ApplyStep0Blok;
        return {
          name: ((b.name as string) ?? "").trim(),
          description: ((b.description as string) ?? "").trim(),
          _uid: b._uid,
        };
      });
    }
  }
  // Fallback to app constants
  return SHIFT_EXPECTATIONS.requirements.map((r) => ({
    name: r.name,
    description: r.description,
  }));
}

// ---------------------------------------------------------------------------
// Template variable replacement
// ---------------------------------------------------------------------------

/**
 * Replace {{min}} and {{max}} in dues body text with formatted amounts.
 */
export function replaceDuesTemplateVars(text: string): string {
  return text
    .replace(/\{\{min\}\}/g, formatCurrency(DUES_INFO.minAmount))
    .replace(/\{\{max\}\}/g, formatCurrency(DUES_INFO.maxAmount));
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStep0Story {
  id: number;
  content: {
    sections?: ApplyStep0Blok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-step-0";

async function fetchApplyStep0Story(version: "draft" | "published"): Promise<ApplyStep0Story | null> {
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
      content: story.content as ApplyStep0Story["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplyStep0Story", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplyStep0Story = unstable_cache(() => fetchApplyStep0Story("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

/**
 * Fetch Apply Step 0 story from Storyblok.
 * Published content is cached for 1 hour (revalidated on-demand via webhook).
 * Draft content always fetches fresh.
 */
export async function getApplyStep0Story(version: "draft" | "published"): Promise<ApplyStep0Story | null> {
  if (version === "draft") return fetchApplyStep0Story("draft");
  return getCachedApplyStep0Story();
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STEP0_DEFAULTS = {
  hero: {
    title: "Before You Apply",
    subtitle: "Please read and acknowledge the following expectations before starting your application.",
  },
  what_we_do: {
    title: "What We Do",
    body: "We make waffles, serve drinks, and throw epic morning dance parties! Waffles & House is a participatory camp — everyone contributes to make the magic happen.",
  },
  commitments: {
    title: "Your Commitments",
    summary: SHIFT_EXPECTATIONS.summary,
  },
  dues: {
    title: "Camp Dues",
    body: `Camp dues are sliding scale from ${formatCurrency(DUES_INFO.minAmount)} to ${formatCurrency(DUES_INFO.maxAmount)} per person. This covers power, water, meals, and all camp infrastructure.`,
    scholarship_note:
      "Pay what you honestly can — if everyone does, it evens out. Scholarships are available if the base amount is out of reach.",
  },
  warning: {
    title: "Self-Reliance Expected",
    body: "We are looking for self-reliant campers who are excited to participate. If you are a first-time burner, please be prepared to discuss your preparation plans during the interview.",
  },
  acknowledgment: {
    label: "I understand the expectations",
    description:
      "I have read and understand the shift requirements, camp dues, and participation expectations. I'm excited to be part of a participatory camp!",
    ready_message: "Ready to continue to the application!",
  },
} as const;

// ---------------------------------------------------------------------------
// Field helpers (extract with fallback)
// ---------------------------------------------------------------------------

/** Get a string field from a blok, falling back to a default. */
export function blokText(blok: ApplyStep0Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
