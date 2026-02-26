/**
 * Sanity-backed Pay Dues content. Types and helpers; getPayDuesStory and getPayDuesStepStory
 * fetch from Sanity (return null when unconfigured).
 */

import { isSanityConfigured } from "./client";

// ---------------------------------------------------------------------------
// Types and helpers (CMS-agnostic)
// ---------------------------------------------------------------------------

export interface PayDuesPageContent {
  title?: string | null;
  subtitle?: string | null;
  scholarship_banner_title?: string | null;
  scholarship_banner_body?: string | null;
  dues_cover_title?: string | null;
  dues_cover_intro?: string | null;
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
  checkout_help_steps?: string | null;
  checkout_help_scholarship_reminder?: string | null;
}

export const PAY_DUES_BLOCK_NAMES = {
  hero: "pay_dues_hero",
  scholarship_banner: "pay_dues_scholarship_banner",
  dues_cover: "pay_dues_dues_cover",
  dues_cover_item: "pay_dues_dues_cover_item",
  paid_message: "pay_dues_paid_message",
  tier_section: "pay_dues_tier_section",
  choose_tier: "pay_dues_choose_tier",
  complete_payment: "pay_dues_complete_payment",
  financial_assistance: "pay_dues_financial_assistance",
  rv: "pay_dues_rv",
  partner: "pay_dues_partner",
  checkout_help: "pay_dues_checkout_help",
} as const;

export interface PayDuesBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface DuesCoverItemEntry {
  title: string;
  icon?: string;
  _uid?: string;
}

export interface PayDuesStory {
  id: number;
  content: { sections?: PayDuesBlok[]; [key: string]: unknown };
}

export const PAY_DUES_STEP_SLUGS = {
  0: "members/pay-dues-step-0",
  1: "members/pay-dues-step-1",
  2: "members/pay-dues-step-2",
} as const;

export const PAY_DUES_STEP_COMPONENT_MAP: Record<string, number> = {
  "pay_dues_step-0": 0,
  "pay_dues_step-1": 1,
  "pay_dues_step-2": 2,
};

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

export function parseLines(value: string | null | undefined): string[] {
  if (!value || typeof value !== "string") return [];
  return value
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

const DUES_TIER_IDS = ["base", "standard", "supporter", "patron"] as const;

export interface TierLabelOverride {
  title?: string;
  subtitle?: string;
  body?: string;
}

export type TierLabelsOverride = Partial<Record<(typeof DUES_TIER_IDS)[number], TierLabelOverride>>;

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

export function getTierLabelsFromBlok(blok: PayDuesBlok): TierLabelsOverride {
  const out: TierLabelsOverride = {};
  const str = (val: unknown): string | undefined => (typeof val === "string" ? val.trim() || undefined : undefined);
  for (const tierId of DUES_TIER_IDS) {
    const title = str(blok[`tier_${tierId}_title`]);
    const subtitle = str(blok[`tier_${tierId}_subtitle`]);
    const body = str(blok[`tier_${tierId}_body`]) ?? richTextToPlainText(blok[`tier_${tierId}_body`]);
    if (title || subtitle || body) {
      out[tierId] = { title, subtitle, body };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sanity fetch (return null = use defaults)
// ---------------------------------------------------------------------------

export async function getPayDuesStory(version: "draft" | "published"): Promise<PayDuesStory | null> {
  if (!isSanityConfigured()) return null;
  return null;
}

export async function getPayDuesStepStory(
  _step: 0 | 1 | 2,
  _version: "draft" | "published",
): Promise<PayDuesStory | null> {
  if (!isSanityConfigured()) return null;
  return null;
}

export async function getPayDuesPageContent(): Promise<PayDuesPageContent | null> {
  const story = await getPayDuesStory("published");
  if (!story?.content) return null;
  return contentToFlat(story.content as Record<string, unknown>);
}
