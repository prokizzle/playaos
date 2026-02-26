/**
 * Storyblok content for the Verify Page (/auth/verify).
 * All fields are optional; app falls back to in-code defaults when empty.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const VERIFY_BLOCK_NAMES = {
  hero: "verify_hero",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface VerifyBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface VerifyStory {
  id: number;
  content: {
    sections?: VerifyBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

const STORY_SLUG = "verify";

async function fetchVerifyStory(version: "draft" | "published"): Promise<VerifyStory | null> {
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
      content: story.content as VerifyStory["content"],
    };
  } catch (err) {
    logError(err, { action: "getVerifyStory", extra: { slug: STORY_SLUG, version } });
    return null;
  }
}

const getCachedVerifyStory = unstable_cache(() => fetchVerifyStory("published"), ["storyblok", STORY_SLUG], {
  revalidate: 3600,
});

export async function getVerifyStory(version: "draft" | "published"): Promise<VerifyStory | null> {
  if (version === "draft") return fetchVerifyStory("draft");
  return getCachedVerifyStory();
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const VERIFY_DEFAULTS = {
  hero: {
    title: "Enter your code",
    subtitle: "We sent a 6-digit code to {email}",
    input_label: "Verification code",
    verify_button: "Verify",
    verifying_button: "Verifying\u2026",
    resent_message: "New code sent! Check your email.",
    no_code_text: "Didn\u2019t receive a code?",
    resend_button: "Resend code",
    resending_button: "Sending\u2026",
    back_link_text: "Back to sign in",
    code_error: "Please enter the 6-digit code",
  },
} as const;

// ---------------------------------------------------------------------------
// Resolved content type (passed from server to client)
// ---------------------------------------------------------------------------

export interface VerifyContent {
  title: string;
  subtitle: string;
  input_label: string;
  verify_button: string;
  verifying_button: string;
  resent_message: string;
  no_code_text: string;
  resend_button: string;
  resending_button: string;
  back_link_text: string;
  code_error: string;
}

/**
 * Resolve a VerifyBlok (or null) into a plain content object.
 * Safe to serialize and pass from server component to client component.
 */
export function resolveVerifyContent(blok: VerifyBlok | null | undefined): VerifyContent {
  const d = VERIFY_DEFAULTS.hero;
  if (!blok) return { ...d };

  function text(field: string, fallback: string): string {
    const val = blok?.[field];
    if (typeof val === "string" && val.trim()) return val.trim();
    return fallback;
  }

  return {
    title: text("title", d.title),
    subtitle: text("subtitle", d.subtitle),
    input_label: text("input_label", d.input_label),
    verify_button: text("verify_button", d.verify_button),
    verifying_button: text("verifying_button", d.verifying_button),
    resent_message: text("resent_message", d.resent_message),
    no_code_text: text("no_code_text", d.no_code_text),
    resend_button: text("resend_button", d.resend_button),
    resending_button: text("resending_button", d.resending_button),
    back_link_text: text("back_link_text", d.back_link_text),
    code_error: text("code_error", d.code_error),
  };
}
