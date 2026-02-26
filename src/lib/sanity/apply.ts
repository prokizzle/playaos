/**
 * Sanity-backed apply flow. Re-exports types and defaults from local apply-* modules
 * and provides get*Story() that fetch from Sanity. When Sanity has no doc or is
 * unconfigured, getters return null and the app uses in-code defaults.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

import type { ApplySignupStory } from "./apply-signup";
import type { ApplyStep0Story } from "./apply-step0";
import type { ApplyStep1Story } from "./apply-step1";
import type { ApplyStep2Story } from "./apply-step2";
import type { ApplyStep3Story } from "./apply-step3";
import type { ApplyStep4Story } from "./apply-step4";
import type { ApplyStep5Story } from "./apply-step5";
import type { ApplyStatusBlok, ApplyStatusStory } from "./apply-status";
import { getClient, isSanityConfigured } from "./client";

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
} from "./apply-signup";

export {
  APPLY_STEP0_BLOCK_NAMES,
  APPLY_STEP0_DEFAULTS,
  blokText as applyStep0BlokText,
  getRequirements,
  replaceDuesTemplateVars,
  type ApplyStep0Blok,
  type ApplyStep0Story,
  type RequirementEntry,
} from "./apply-step0";

export {
  APPLY_STATUS_BLOCK_NAMES,
  APPLY_STATUS_DEFAULTS,
  blokText as applyStatusBlokText,
  type ApplyStatusBlok,
  type ApplyStatusStory,
} from "./apply-status";

export {
  APPLY_STEP1_BLOCK_NAMES,
  APPLY_STEP1_DEFAULTS,
  blokText as applyStep1BlokText,
  type ApplyStep1Blok,
  type ApplyStep1Story,
} from "./apply-step1";
export {
  APPLY_STEP2_BLOCK_NAMES,
  APPLY_STEP2_DEFAULTS,
  blokText as applyStep2BlokText,
  type ApplyStep2Blok,
  type ApplyStep2Story,
} from "./apply-step2";
export {
  APPLY_STEP3_BLOCK_NAMES,
  APPLY_STEP3_DEFAULTS,
  blokText as applyStep3BlokText,
  type ApplyStep3Blok,
  type ApplyStep3Story,
} from "./apply-step3";
export {
  APPLY_STEP4_BLOCK_NAMES,
  APPLY_STEP4_DEFAULTS,
  blokText as applyStep4BlokText,
  type ApplyStep4Blok,
  type ApplyStep4Story,
} from "./apply-step4";
export {
  APPLY_STEP5_BLOCK_NAMES,
  APPLY_STEP5_DEFAULTS,
  blokText as applyStep5BlokText,
  type ApplyStep5Blok,
  type ApplyStep5Story,
} from "./apply-step5";

export async function getApplySignupStory(_version: "draft" | "published"): Promise<ApplySignupStory | null> {
  if (!isSanityConfigured()) return null;
  return null;
}

export async function getApplyStep0Story(_version: "draft" | "published"): Promise<ApplyStep0Story | null> {
  if (!isSanityConfigured()) return null;
  return null;
}

export async function getApplyStep1Story(_version: "draft" | "published"): Promise<ApplyStep1Story | null> {
  return null;
}
export async function getApplyStep2Story(_version: "draft" | "published"): Promise<ApplyStep2Story | null> {
  return null;
}
export async function getApplyStep3Story(_version: "draft" | "published"): Promise<ApplyStep3Story | null> {
  return null;
}
export async function getApplyStep4Story(_version: "draft" | "published"): Promise<ApplyStep4Story | null> {
  return null;
}
export async function getApplyStep5Story(_version: "draft" | "published"): Promise<ApplyStep5Story | null> {
  return null;
}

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
    logError(err, { action: "getApplyStatusStory", extra: { source: "sanity" } });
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
