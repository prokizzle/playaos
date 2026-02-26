/**
 * Storyblok content for the member Pay Dues page.
 * All fields are optional; app falls back to in-code defaults when empty.
 *
 * Option B (block-based): story has content.sections (array of bloks).
 * Each blok has component, _editable, and type-specific fields.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

export interface PayDuesPageContent {
  title?: string | null;
  subtitle?: string | null;
  scholarship_banner_title?: string | null;
  scholarship_banner_body?: string | null;
  dues_cover_title?: string | null;
  dues_cover_intro?: string | null;
  /** One label per line */
  dues_cover_items?: string | null;
  paid_message_prefix?: string | null;
  paid_message_suffix?: string | null;
  choose_tier_title?: string | null;
  choose_tier_intro?: string | null;
  complete_payment_title?: string | null;
  nonprofit_note?: string | null;
  min_tier_reason?: string | null;
  financial_assistance_title?: string | null;
  financial_assistance_body?: string | null;
  rv_title?: string | null;
  rv_body?: string | null;
  partner_title?: string | null;
  partner_body?: string | null;
  checkout_help_title?: string | null;
  /** One step per line */
  checkout_help_steps?: string | null;
  checkout_help_scholarship_reminder?: string | null;
}

/** Block component names for Pay Dues page (option B). Must match Storyblok schema. */
export const PAY_DUES_BLOCK_NAMES = {
  hero: "pay_dues_hero",
  scholarship_banner: "pay_dues_scholarship_banner",
  dues_cover: "pay_dues_dues_cover",
  /** Nested block inside pay_dues_dues_cover items (Blocks field). */
  dues_cover_item: "pay_dues_dues_cover_item",
  paid_message: "pay_dues_paid_message",
  tier_section: "pay_dues_tier_section",
  /** Choose-tier card only; order with pay_dues_complete_payment in sections. */
  choose_tier: "pay_dues_choose_tier",
  /** Complete-payment (Givebutter) card only; order with pay_dues_choose_tier in sections. */
  complete_payment: "pay_dues_complete_payment",
  financial_assistance: "pay_dues_financial_assistance",
  rv: "pay_dues_rv",
  partner: "pay_dues_partner",
  checkout_help: "pay_dues_checkout_help",
} as const;

/** Blok as returned by Storyblok (draft or published). */
export interface PayDuesBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

/** Normalized dues cover item: title + optional icon key; _uid for stable keys when from blocks. */
export interface DuesCoverItemEntry {
  title: string;
  icon?: string;
  _uid?: string;
}

/**
 * Normalize dues cover items from blok.
 * - If items is an array of bloks (pay_dues_dues_cover_item), return { title, icon, _uid }[].
 * - If items is a string (legacy, one label per line), return { title }[] (no icon; component uses default icons by index).
 */
export function getDuesCoverItems(blok: PayDuesBlok): DuesCoverItemEntry[] {
  const raw = blok.items;
  if (Array.isArray(raw) && raw.length > 0) {
    const first = raw[0] as PayDuesBlok | undefined;
    if (first && typeof first === "object" && "component" in first && first._uid) {
      return raw.map((entry) => {
        const b = entry as PayDuesBlok;
        const title = (b.title as string | undefined)?.trim() || "";
        const icon = (b.icon as string | undefined)?.trim() || undefined;
        return { title, icon, _uid: b._uid };
      });
    }
  }
  const text = typeof raw === "string" ? raw : "";
  return parseLines(text).map((title) => ({ title }));
}

/** Full story for Pay Dues. Option B: content.sections is array of bloks. */
export interface PayDuesStory {
  id: number;
  content: {
    sections?: PayDuesBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Per-step stories (wizard steps 0-2, each a separate Storyblok story)
// ---------------------------------------------------------------------------

/** Storyblok story slugs for each wizard step. */
export const PAY_DUES_STEP_SLUGS = {
  0: "members/pay-dues-step-0",
  1: "members/pay-dues-step-1",
  2: "members/pay-dues-step-2",
} as const;

/** Map _storyblok_c (content type) to wizard step number for preview routing. */
export const PAY_DUES_STEP_COMPONENT_MAP: Record<string, number> = {
  "pay_dues_step-0": 0,
  "pay_dues_step-1": 1,
  "pay_dues_step-2": 2,
};

async function fetchPayDuesStepStory(step: 0 | 1 | 2, version: "draft" | "published"): Promise<PayDuesStory | null> {
  const token = process.env.NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN;
  if (!token) return null;

  const slug = PAY_DUES_STEP_SLUGS[step];
  try {
    const { getStoryblokApi } = await import("@/lib/storyblok");
    const api = getStoryblokApi();
    const { data } = await api.get(`cdn/stories/${slug}`, {
      version,
      cv: version === "draft" ? Date.now() : undefined,
    });
    const story = data?.story;
    if (!story?.content) return null;
    return {
      id: story.id,
      content: story.content as PayDuesStory["content"],
    };
  } catch (err) {
    logError(err, { action: "fetchPayDuesStepStory", extra: { slug, step, version } });
    return null;
  }
}

const getCachedStep0 = unstable_cache(
  () => fetchPayDuesStepStory(0, "published"),
  ["storyblok", PAY_DUES_STEP_SLUGS[0]],
  {
    revalidate: 3600,
  },
);
const getCachedStep1 = unstable_cache(
  () => fetchPayDuesStepStory(1, "published"),
  ["storyblok", PAY_DUES_STEP_SLUGS[1]],
  {
    revalidate: 3600,
  },
);
const getCachedStep2 = unstable_cache(
  () => fetchPayDuesStepStory(2, "published"),
  ["storyblok", PAY_DUES_STEP_SLUGS[2]],
  {
    revalidate: 3600,
  },
);

const STEP_CACHE_FNS = [getCachedStep0, getCachedStep1, getCachedStep2] as const;

/**
 * Fetch a Pay Dues step story from Storyblok.
 * Published content is cached for 1 hour; draft always fetches fresh.
 */
export async function getPayDuesStepStory(
  step: 0 | 1 | 2,
  version: "draft" | "published",
): Promise<PayDuesStory | null> {
  if (version === "draft") return fetchPayDuesStepStory(step, version);
  return STEP_CACHE_FNS[step]();
}

// ---------------------------------------------------------------------------
// Legacy single-story (will be deprecated once step stories are active)
// ---------------------------------------------------------------------------

const STORY_SLUG = "members/pay-dues-page";

async function fetchPayDuesStory(version: "draft" | "published"): Promise<PayDuesStory | null> {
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
      content: story.content as PayDuesStory["content"],
    };
  } catch (err) {
    logError(err, { action: "getPayDuesStory", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedPayDuesStory = unstable_cache(() => fetchPayDuesStory("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

/**
 * Fetch full Pay Dues story from Storyblok (for block-based page or legacy flat content).
 * Published content is cached for 1 hour (revalidated on-demand via webhook).
 * Draft content always fetches fresh.
 */
export async function getPayDuesStory(version: "draft" | "published"): Promise<PayDuesStory | null> {
  if (version === "draft") return fetchPayDuesStory("draft");
  return getCachedPayDuesStory();
}

/**
 * Map flat story content to PayDuesPageContent (legacy format).
 * Exported for use when story has no sections (fallback to legacy layout).
 */
export function contentToFlat(content: Record<string, unknown>): PayDuesPageContent {
  return {
    title: (content.title as string | null) ?? null,
    subtitle: (content.subtitle as string | null) ?? null,
    scholarship_banner_title: (content.scholarship_banner_title as string | null) ?? null,
    scholarship_banner_body: (content.scholarship_banner_body as string | null) ?? null,
    dues_cover_title: (content.dues_cover_title as string | null) ?? null,
    dues_cover_intro: (content.dues_cover_intro as string | null) ?? null,
    dues_cover_items: (content.dues_cover_items as string | null) ?? null,
    paid_message_prefix: (content.paid_message_prefix as string | null) ?? null,
    paid_message_suffix: (content.paid_message_suffix as string | null) ?? null,
    choose_tier_title: (content.choose_tier_title as string | null) ?? null,
    choose_tier_intro: (content.choose_tier_intro as string | null) ?? null,
    complete_payment_title: (content.complete_payment_title as string | null) ?? null,
    nonprofit_note: (content.nonprofit_note as string | null) ?? null,
    min_tier_reason: (content.min_tier_reason as string | null) ?? null,
    financial_assistance_title: (content.financial_assistance_title as string | null) ?? null,
    financial_assistance_body: (content.financial_assistance_body as string | null) ?? null,
    rv_title: (content.rv_title as string | null) ?? null,
    rv_body: (content.rv_body as string | null) ?? null,
    partner_title: (content.partner_title as string | null) ?? null,
    partner_body: (content.partner_body as string | null) ?? null,
    checkout_help_title: (content.checkout_help_title as string | null) ?? null,
    checkout_help_steps: (content.checkout_help_steps as string | null) ?? null,
    checkout_help_scholarship_reminder: (content.checkout_help_scholarship_reminder as string | null) ?? null,
  };
}

/**
 * Fetch Pay Dues page content from Storyblok (flat/legacy format).
 * Returns null if token missing, story missing, or fetch fails (caller uses fallbacks).
 */
export async function getPayDuesPageContent(): Promise<PayDuesPageContent | null> {
  const story = await getPayDuesStory("published");
  if (!story?.content) return null;
  return contentToFlat(story.content as Record<string, unknown>);
}

/** Parse newline-separated list, trim, skip empty */
export function parseLines(value: string | null | undefined): string[] {
  if (!value || typeof value !== "string") return [];
  return value
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Tier IDs for iteration (must match DuesTier) */
const DUES_TIER_IDS = ["base", "standard", "supporter", "patron"] as const;

/** Override title (name), subtitle (guideline), body (description) per tier from Storyblok */
export interface TierLabelOverride {
  title?: string;
  subtitle?: string;
  body?: string;
}

export type TierLabelsOverride = Partial<Record<(typeof DUES_TIER_IDS)[number], TierLabelOverride>>;

/** Extract plain text from a Storyblok richtext document by walking text nodes. */
function richTextToPlainText(val: unknown): string | undefined {
  if (typeof val !== "object" || val === null || !("type" in val) || !("content" in val)) return undefined;
  const content = (val as { content?: unknown[] }).content;
  if (!Array.isArray(content)) return undefined;

  const texts: string[] = [];
  function walk(nodes: unknown[]) {
    for (const node of nodes) {
      if (typeof node !== "object" || node === null) continue;
      const n = node as Record<string, unknown>;
      if (n.type === "text" && typeof n.text === "string") texts.push(n.text);
      if (Array.isArray(n.content)) walk(n.content);
    }
  }
  walk(content);
  const text = texts.join("").trim();
  return text || undefined;
}

/**
 * Extract tier title/subtitle/body overrides from a Storyblok blok (choose_tier or tier_section).
 * Field names: tier_{base|standard|supporter|patron}_title, _subtitle, _body.
 */
export function getTierLabelsFromBlok(blok: PayDuesBlok): TierLabelsOverride {
  const out: TierLabelsOverride = {};
  const str = (val: unknown): string | undefined => (typeof val === "string" ? val.trim() || undefined : undefined);
  for (const tierId of DUES_TIER_IDS) {
    const title = str(blok[`tier_${tierId}_title`]);
    const subtitle = str(blok[`tier_${tierId}_subtitle`]);
    // body may be a richtext document object or a plain string
    const body = str(blok[`tier_${tierId}_body`]) ?? richTextToPlainText(blok[`tier_${tierId}_body`]);
    if (title || subtitle || body) {
      out[tierId] = { title, subtitle, body };
    }
  }
  return out;
}
