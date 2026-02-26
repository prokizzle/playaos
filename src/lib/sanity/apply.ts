/**
 * Sanity-backed apply flow. Re-exports types and defaults from Storyblok modules
 * and provides get*Story() that fetch from Sanity. When Sanity has no doc or is
 * unconfigured, getters return null and the app uses in-code defaults.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";

// Re-export all apply-signup types and defaults (used by apply page and blocks)
export {
  APPLY_SIGNUP_BLOCK_NAMES,
  APPLY_SIGNUP_DEFAULTS,
  blokText as applySignupBlokText,
  getAmenities,
  getEvents,
  getPerks,
  getShifts,
  getTiers,
  type AmenityEntry,
  type ApplySignupBlok,
  type ApplySignupStory,
  type EventEntry,
  type PerkEntry,
  type ShiftEntry,
  type TierEntry,
} from "@/lib/storyblok/apply-signup";

// Re-export apply-step0
export {
  APPLY_STEP0_BLOCK_NAMES,
  APPLY_STEP0_DEFAULTS,
  blokText as applyStep0BlokText,
  getRequirements,
  replaceDuesTemplateVars,
  type ApplyStep0Blok,
  type ApplyStep0Story,
  type RequirementEntry,
} from "@/lib/storyblok/apply-step0";

// Re-export apply-status types and defaults; override getApplyStatusStory with Sanity
export {
  APPLY_STATUS_BLOCK_NAMES,
  APPLY_STATUS_DEFAULTS,
  blokText as applyStatusBlokText,
  type ApplyStatusBlok,
  type ApplyStatusStory,
} from "@/lib/storyblok/apply-status";

import type { ApplyStatusBlok, ApplyStatusStory } from "@/lib/storyblok/apply-status";

// ---------------------------------------------------------------------------
// Sanity fetch: apply signup (return null = use defaults until Sanity doc exists)
// ---------------------------------------------------------------------------

export async function getApplySignupStory(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-signup").ApplySignupStory | null> {
  if (!isSanityConfigured()) return null;
  // TODO: GROQ for applySignup document and map to ApplySignupStory
  return null;
}

// ---------------------------------------------------------------------------
// Sanity fetch: apply step 0 (return null = use defaults)
// ---------------------------------------------------------------------------

export async function getApplyStep0Story(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-step0").ApplyStep0Story | null> {
  if (!isSanityConfigured()) return null;
  // TODO: GROQ for applyStep0 and map to ApplyStep0Story
  return null;
}

// Step 1–5: return null until Sanity docs exist (app uses defaults)
export async function getApplyStep1Story(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-step1").ApplyStep1Story | null> {
  return null;
}
export async function getApplyStep2Story(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-step2").ApplyStep2Story | null> {
  return null;
}
export async function getApplyStep3Story(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-step3").ApplyStep3Story | null> {
  return null;
}
export async function getApplyStep4Story(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-step4").ApplyStep4Story | null> {
  return null;
}
export async function getApplyStep5Story(
  _version: "draft" | "published",
): Promise<import("@/lib/storyblok/apply-step5").ApplyStep5Story | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Sanity fetch: apply status (implemented)
// ---------------------------------------------------------------------------

const APPLY_STATUS_QUERY = `*[_type == "applyStatus"][0]{
  _id,
  content {
    pending_title, pending_description, pending_badge,
    invite_sent_title, invite_sent_description, invite_sent_badge, invite_help,
    interview_scheduled_title, interview_scheduled_description, interview_scheduled_badge, interview_label,
    interviewed_title, interviewed_description, interviewed_badge,
    approved_title, approved_description, approved_badge, dashboard_button,
    rejected_title, rejected_description, rejected_badge,
    details_heading, applied_label, year_label
  }
}`;

async function fetchApplyStatusFromSanity(useDraft: boolean): Promise<ApplyStatusStory | null> {
  if (!isSanityConfigured()) return null;
  try {
    const client = getClient(useDraft);
    const doc = await client.fetch<{ _id: string; content: Record<string, string | null | undefined> | null } | null>(
      APPLY_STATUS_QUERY,
    );
    if (!doc?.content) return null;
    const c = doc.content;
    const contentBlok: ApplyStatusBlok = {
      _uid: "content",
      component: "apply_status_content",
      ...c,
    };
    return {
      id: 0,
      content: { sections: [contentBlok] },
    };
  } catch (err) {
    logError(err, { action: "getApplyStatusStory", source: "sanity" });
    return null;
  }
}

const getCachedApplyStatusStory = unstable_cache(
  () => fetchApplyStatusFromSanity(false),
  ["sanity", "applyStatus"],
  { revalidate: 3600 },
);

export async function getApplyStatusStory(version: "draft" | "published"): Promise<ApplyStatusStory | null> {
  if (version === "draft") return fetchApplyStatusFromSanity(true);
  return getCachedApplyStatusStory();
}
