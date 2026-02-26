/**
 * Sanity content for the Verify Page (/auth/verify).
 * Returns same shape as legacy Storyblok for page/component compatibility.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";

export const VERIFY_BLOCK_NAMES = {
  hero: "verify_hero",
} as const;

export interface VerifyBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface VerifyStory {
  id: number;
  content: {
    sections?: VerifyBlok[];
    [key: string]: unknown;
  };
}

export const VERIFY_DEFAULTS = {
  hero: {
    title: "Enter your code",
    subtitle: "We sent a 6-digit code to {email}",
    input_label: "Verification code",
    verify_button: "Verify",
    verifying_button: "Verifying…",
    resent_message: "New code sent! Check your email.",
    no_code_text: "Didn't receive a code?",
    resend_button: "Resend code",
    resending_button: "Sending…",
    back_link_text: "Back to sign in",
    code_error: "Please enter the 6-digit code",
  },
} as const;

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

const VERIFY_QUERY = `*[_type == "verify"][0]{
  _id,
  hero {
    title,
    subtitle,
    input_label,
    verify_button,
    verifying_button,
    resent_message,
    no_code_text,
    resend_button,
    resending_button,
    back_link_text,
    code_error
  }
}`;

async function fetchVerifyFromSanity(useDraft: boolean): Promise<VerifyStory | null> {
  if (!isSanityConfigured()) return null;

  try {
    const client = getClient(useDraft);
    const doc = await client.fetch<{
      _id: string;
      hero: Record<string, string | null | undefined> | null;
    } | null>(VERIFY_QUERY);

    if (!doc?.hero) return null;

    const h = doc.hero;
    const heroBlok: VerifyBlok = {
      _uid: "hero",
      component: VERIFY_BLOCK_NAMES.hero,
      title: h.title ?? undefined,
      subtitle: h.subtitle ?? undefined,
      input_label: h.input_label ?? undefined,
      verify_button: h.verify_button ?? undefined,
      verifying_button: h.verifying_button ?? undefined,
      resent_message: h.resent_message ?? undefined,
      no_code_text: h.no_code_text ?? undefined,
      resend_button: h.resend_button ?? undefined,
      resending_button: h.resending_button ?? undefined,
      back_link_text: h.back_link_text ?? undefined,
      code_error: h.code_error ?? undefined,
    };

    return {
      id: 0,
      content: { sections: [heroBlok] },
    };
  } catch (err) {
    logError(err, { action: "getVerifyStory", extra: { source: "sanity" } });
    return null;
  }
}

const getCachedVerifyStory = unstable_cache(
  () => fetchVerifyFromSanity(false),
  ["sanity", "verify"],
  { revalidate: 3600 },
);

export async function getVerifyStory(version: "draft" | "published"): Promise<VerifyStory | null> {
  if (version === "draft") return fetchVerifyFromSanity(true);
  return getCachedVerifyStory();
}

export function resolveVerifyContent(blok: VerifyBlok | null | undefined): VerifyContent {
  const d = VERIFY_DEFAULTS.hero;
  if (!blok) return { ...d };
  const b = blok;

  function text(field: string, fallback: string): string {
    const val = b[field];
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
