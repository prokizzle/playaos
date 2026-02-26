/**
 * Storyblok content for the Apply Signup page (pre-auth view at /apply).
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import {
  CAMP_AMENITIES,
  CAMP_EVENTS,
  CAMP_OVERVIEW,
  DUES_INFO,
  DUES_TIERS,
  formatCurrency,
  SHIFT_EXPECTATIONS,
} from "@/lib/content";
import { logError } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_SIGNUP_BLOCK_NAMES = {
  hero: "apply_signup_hero",
  perks: "apply_signup_perks",
  perk_item: "apply_signup_perk_item",
  camp_info: "apply_signup_camp_info",
  event: "apply_signup_event",
  shift: "apply_signup_shift",
  amenity: "apply_signup_amenity",
  tier: "apply_signup_tier",
  email_form: "apply_signup_email_form",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplySignupBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Nested entry types
// ---------------------------------------------------------------------------

export interface PerkEntry {
  text: string;
  _uid?: string;
}

export interface EventEntry {
  name: string;
  day: string;
  description: string;
  _uid?: string;
}

export interface ShiftEntry {
  name: string;
  duration: string;
  description: string;
  _uid?: string;
}

export interface AmenityEntry {
  name: string;
  icon: string;
  _uid?: string;
}

export interface TierEntry {
  name: string;
  amount: string;
  guideline: string;
  _uid?: string;
}

// ---------------------------------------------------------------------------
// Nested block extractors
// ---------------------------------------------------------------------------

function extractNestedBloks<T>(raw: unknown, mapper: (b: ApplySignupBlok) => T): T[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const first = raw[0] as ApplySignupBlok | undefined;
  if (!first || typeof first !== "object" || !("_uid" in first)) return null;
  return raw.map((entry) => mapper(entry as ApplySignupBlok));
}

export function getPerks(blok: ApplySignupBlok): PerkEntry[] {
  return (
    extractNestedBloks(blok.perks, (b) => ({
      text: ((b.text as string) ?? "").trim(),
      _uid: b._uid,
    })) ?? APPLY_SIGNUP_DEFAULTS.perks.items
  );
}

export function getEvents(blok: ApplySignupBlok): EventEntry[] {
  return (
    extractNestedBloks(blok.events, (b) => ({
      name: ((b.name as string) ?? "").trim(),
      day: ((b.day as string) ?? "").trim(),
      description: ((b.description as string) ?? "").trim(),
      _uid: b._uid,
    })) ?? APPLY_SIGNUP_DEFAULTS.camp_info.events
  );
}

export function getShifts(blok: ApplySignupBlok): ShiftEntry[] {
  return (
    extractNestedBloks(blok.shifts, (b) => ({
      name: ((b.name as string) ?? "").trim(),
      duration: ((b.duration as string) ?? "").trim(),
      description: ((b.description as string) ?? "").trim(),
      _uid: b._uid,
    })) ?? APPLY_SIGNUP_DEFAULTS.camp_info.shifts
  );
}

export function getAmenities(blok: ApplySignupBlok): AmenityEntry[] {
  return (
    extractNestedBloks(blok.amenities, (b) => ({
      name: ((b.name as string) ?? "").trim(),
      icon: ((b.icon as string) ?? "trophy").trim(),
      _uid: b._uid,
    })) ?? APPLY_SIGNUP_DEFAULTS.camp_info.amenities
  );
}

export function getTiers(blok: ApplySignupBlok): TierEntry[] {
  return (
    extractNestedBloks(blok.tiers, (b) => ({
      name: ((b.name as string) ?? "").trim(),
      amount: ((b.amount as string) ?? "").trim(),
      guideline: ((b.guideline as string) ?? "").trim(),
      _uid: b._uid,
    })) ?? APPLY_SIGNUP_DEFAULTS.camp_info.tiers
  );
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplySignupStory {
  id: number;
  content: {
    sections?: ApplySignupBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "apply/apply-signup";

async function fetchApplySignupStory(version: "draft" | "published"): Promise<ApplySignupStory | null> {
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
      content: story.content as ApplySignupStory["content"],
    };
  } catch (err) {
    logError(err, { action: "getApplySignupStory", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedApplySignupStory = unstable_cache(() => fetchApplySignupStory("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getApplySignupStory(version: "draft" | "published"): Promise<ApplySignupStory | null> {
  if (version === "draft") return fetchApplySignupStory("draft");
  return getCachedApplySignupStory();
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const APPLY_SIGNUP_DEFAULTS = {
  hero: {
    title: "Camper Application",
    subtitle: `Join our community for Burning Man ${new Date().getFullYear()}`,
  },
  perks: {
    items: [
      { text: "Unlimited waffles + daily dinner service" },
      { text: "Power, water, showers & shade structures" },
      { text: "Dance floor with house music" },
      { text: "~100 person participatory community" },
    ] as PerkEntry[],
    footer: "Takes about 5 minutes to complete",
  },
  camp_info: {
    header_title: "What You're Signing Up For",
    header_subtitle: "Learn about camp life, expectations, and dues",
    overview_title: "Who We Are",
    overview_tagline: CAMP_OVERVIEW.tagline,
    overview_description: CAMP_OVERVIEW.description,
    events_title: "Key Events",
    events: CAMP_EVENTS.map((e) => ({ name: e.name, day: e.day, description: e.description })) as EventEntry[],
    shifts_title: "What We Ask of You",
    shifts_summary: SHIFT_EXPECTATIONS.summary,
    shifts: SHIFT_EXPECTATIONS.requirements.map((r) => ({
      name: r.name,
      duration: r.duration,
      description: r.description,
    })) as ShiftEntry[],
    amenities_title: "What We Provide",
    amenities: CAMP_AMENITIES.map((a) => ({ name: a.name, icon: a.icon })) as AmenityEntry[],
    amenities_footer: "...and more! Full power grid, storage, refrigerated kitchen, etc.",
    dues_title: "Camp Dues",
    dues_body: `Sliding scale from ${formatCurrency(DUES_INFO.minAmount)} to ${formatCurrency(DUES_INFO.maxAmount)}. We believe in making Burning Man accessible — pay what you honestly can.`,
    tiers: DUES_TIERS.map((t) => ({
      name: t.name,
      amount: formatCurrency(t.amount),
      guideline: t.guideline,
    })) as TierEntry[],
    nonprofit_note: DUES_INFO.nonprofitNote,
    scholarship_note: DUES_INFO.scholarshipNote,
  },
  email_form: {
    title: "Let's Get Started",
    subtitle: "Enter your email to begin or continue your application",
    button_text: "Continue with Email",
    opt_in_text: "Send me updates about Waffles & House events and community news",
    footer_text: "We'll send you a secure link to access your application. No password needed.",
    success_title: "Check Your Email",
    success_body: "Click the link in the email to continue your application. The link expires in 1 hour.",
  },
  login_text: "Already a member?",
} as const;

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplySignupBlok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
