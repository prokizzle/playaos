/**
 * Sanity-backed Pay Dues content. Re-exports types and helpers from Storyblok;
 * getPayDuesStory and getPayDuesStepStory fetch from Sanity (return null when unconfigured).
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";

export type {
  DuesCoverItemEntry,
  PayDuesBlok,
  PayDuesPageContent,
  PayDuesStory,
  TierLabelOverride,
  TierLabelsOverride,
} from "@/lib/storyblok/pay-dues";

export {
  contentToFlat,
  getDuesCoverItems,
  getTierLabelsFromBlok,
  parseLines,
  PAY_DUES_BLOCK_NAMES,
  PAY_DUES_STEP_COMPONENT_MAP,
  PAY_DUES_STEP_SLUGS,
} from "@/lib/storyblok/pay-dues";

import type { PayDuesPageContent, PayDuesStory } from "@/lib/storyblok/pay-dues";
import { contentToFlat } from "@/lib/storyblok/pay-dues";

// ---------------------------------------------------------------------------
// Sanity fetch: pay dues story and step stories (return null = use defaults)
// ---------------------------------------------------------------------------

export async function getPayDuesStory(version: "draft" | "published"): Promise<PayDuesStory | null> {
  if (!isSanityConfigured()) return null;
  // TODO: GROQ for payDuesPage document and map to PayDuesStory
  return null;
}

export async function getPayDuesStepStory(
  step: 0 | 1 | 2,
  version: "draft" | "published",
): Promise<PayDuesStory | null> {
  if (!isSanityConfigured()) return null;
  // TODO: GROQ for payDuesStep0/1/2 and map to PayDuesStory
  return null;
}

/**
 * Fetch Pay Dues page content (flat format). Uses Sanity getPayDuesStory.
 */
export async function getPayDuesPageContent(): Promise<PayDuesPageContent | null> {
  const story = await getPayDuesStory("published");
  if (!story?.content) return null;
  return contentToFlat(story.content as Record<string, unknown>);
}
