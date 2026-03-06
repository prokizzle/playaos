/**
 * Apply flow content types, defaults, and helpers.
 * Sanity removed — fetch functions return null (no CMS connected).
 */

import type { ApplySignupStory } from "./apply-signup";
import type { ApplyStatusBlok, ApplyStatusStory } from "./apply-status";
import type { ApplyStep0Story } from "./apply-step0";
import type { ApplyStep1Story } from "./apply-step1";
import type { ApplyStep2Story } from "./apply-step2";
import type { ApplyStep3Story } from "./apply-step3";
import type { ApplyStep4Story } from "./apply-step4";
import type { ApplyStep5Story } from "./apply-step5";

export {
  type AmenityEntry,
  APPLY_SIGNUP_BLOCK_NAMES,
  APPLY_SIGNUP_DEFAULTS,
  type ApplySignupBlok,
  type ApplySignupStory,
  blokText as applySignupBlokText,
  type EventEntry,
  getAmenities,
  getEvents,
  getPerks,
  getShifts,
  getTiers,
  type PerkEntry,
  type ShiftEntry,
  type TierEntry,
} from "./apply-signup";
export {
  APPLY_STATUS_BLOCK_NAMES,
  APPLY_STATUS_DEFAULTS,
  type ApplyStatusBlok,
  type ApplyStatusStory,
  blokText as applyStatusBlokText,
} from "./apply-status";
export {
  APPLY_STEP0_BLOCK_NAMES,
  APPLY_STEP0_DEFAULTS,
  type ApplyStep0Blok,
  type ApplyStep0Story,
  blokText as applyStep0BlokText,
  getRequirements,
  type RequirementEntry,
  replaceDuesTemplateVars,
} from "./apply-step0";
export {
  APPLY_STEP1_BLOCK_NAMES,
  APPLY_STEP1_DEFAULTS,
  type ApplyStep1Blok,
  type ApplyStep1Story,
  blokText as applyStep1BlokText,
} from "./apply-step1";
export {
  APPLY_STEP2_BLOCK_NAMES,
  APPLY_STEP2_DEFAULTS,
  type ApplyStep2Blok,
  type ApplyStep2Story,
  blokText as applyStep2BlokText,
} from "./apply-step2";
export {
  APPLY_STEP3_BLOCK_NAMES,
  APPLY_STEP3_DEFAULTS,
  type ApplyStep3Blok,
  type ApplyStep3Story,
  blokText as applyStep3BlokText,
} from "./apply-step3";
export {
  APPLY_STEP4_BLOCK_NAMES,
  APPLY_STEP4_DEFAULTS,
  type ApplyStep4Blok,
  type ApplyStep4Story,
  blokText as applyStep4BlokText,
} from "./apply-step4";
export {
  APPLY_STEP5_BLOCK_NAMES,
  APPLY_STEP5_DEFAULTS,
  type ApplyStep5Blok,
  type ApplyStep5Story,
  blokText as applyStep5BlokText,
} from "./apply-step5";

export async function getApplySignupStory(_version: "draft" | "published"): Promise<ApplySignupStory | null> {
  return null;
}

export async function getApplyStep0Story(_version: "draft" | "published"): Promise<ApplyStep0Story | null> {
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

export async function getApplyStatusStory(_version: "draft" | "published"): Promise<ApplyStatusStory | null> {
  return null;
}
