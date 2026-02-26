/**
 * Sanity content for the Login Page (/login).
 * Returns same shape as legacy Storyblok for page/component compatibility.
 */

import { unstable_cache } from "next/cache";

import { getCampBranding } from "@/config/camp";
import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";

export const LOGIN_BLOCK_NAMES = {
  hero: "login_hero",
} as const;

export interface LoginBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface LoginStory {
  id: number;
  content: {
    sections?: LoginBlok[];
    [key: string]: unknown;
  };
}

export interface LoginContent {
  brand_title: string;
  brand_heading: string;
  brand_subtitle: string;
  sign_in_title: string;
  sign_in_subtitle: string;
  google_button_text: string;
  apple_button_text: string;
  apple_note: string;
  magic_link_legend: string;
  magic_link_helper: string;
  magic_link_button: string;
  magic_link_sending: string;
  password_legend: string;
  password_button: string;
  password_signing_in: string;
  forgot_password_link: string;
}

const LOGIN_QUERY = `*[_type == "login"][0]{
  _id,
  hero {
    brand_title,
    brand_heading,
    brand_subtitle,
    sign_in_title,
    sign_in_subtitle,
    google_button_text,
    apple_button_text,
    apple_note,
    magic_link_legend,
    magic_link_helper,
    magic_link_button,
    magic_link_sending,
    password_legend,
    password_button,
    password_signing_in,
    forgot_password_link
  }
}`;

async function fetchLoginFromSanity(useDraft: boolean): Promise<LoginStory | null> {
  if (!isSanityConfigured()) return null;

  try {
    const client = getClient(useDraft);
    const doc = await client.fetch<{
      _id: string;
      hero: Record<string, string | null | undefined> | null;
    } | null>(LOGIN_QUERY);

    if (!doc?.hero) return null;

    const h = doc.hero;
    const heroBlok: LoginBlok = {
      _uid: "hero",
      component: LOGIN_BLOCK_NAMES.hero,
      brand_title: h.brand_title ?? undefined,
      brand_heading: h.brand_heading ?? undefined,
      brand_subtitle: h.brand_subtitle ?? undefined,
      sign_in_title: h.sign_in_title ?? undefined,
      sign_in_subtitle: h.sign_in_subtitle ?? undefined,
      google_button_text: h.google_button_text ?? undefined,
      apple_button_text: h.apple_button_text ?? undefined,
      apple_note: h.apple_note ?? undefined,
      magic_link_legend: h.magic_link_legend ?? undefined,
      magic_link_helper: h.magic_link_helper ?? undefined,
      magic_link_button: h.magic_link_button ?? undefined,
      magic_link_sending: h.magic_link_sending ?? undefined,
      password_legend: h.password_legend ?? undefined,
      password_button: h.password_button ?? undefined,
      password_signing_in: h.password_signing_in ?? undefined,
      forgot_password_link: h.forgot_password_link ?? undefined,
    };

    return {
      id: 0,
      content: { sections: [heroBlok] },
    };
  } catch (err) {
    logError(err, { action: "getLoginStory", extra: { source: "sanity" } });
    return null;
  }
}

const getCachedLoginStory = unstable_cache(
  () => fetchLoginFromSanity(false),
  ["sanity", "login"],
  { revalidate: 3600 },
);

export async function getLoginStory(version: "draft" | "published"): Promise<LoginStory | null> {
  if (version === "draft") return fetchLoginFromSanity(true);
  return getCachedLoginStory();
}

function getLoginDefaults(): LoginContent {
  const c = getCampBranding();
  return {
    brand_title: c.name,
    brand_heading: "Hello again",
    brand_subtitle: "Sign in to your account to continue",
    sign_in_title: "Sign in",
    sign_in_subtitle:
      "Choose how you'd like to sign in. Magic link required for first-time applicants.",
    google_button_text: "Continue with Google",
    apple_button_text: "Sign in with Apple",
    apple_note: "",
    magic_link_legend: "Email me a sign-in code",
    magic_link_helper: "Enter your email and we'll send you a 6-digit code. No password needed.",
    magic_link_button: "Send code",
    magic_link_sending: "Sending…",
    password_legend: "Sign in with password",
    password_button: "Sign in",
    password_signing_in: "Signing in…",
    forgot_password_link: "Forgot password?",
  };
}

export function resolveLoginContent(blok: LoginBlok | null | undefined): LoginContent {
  const d = getLoginDefaults();
  if (!blok) return { ...d };
  const b = blok;

  function text(field: string, fallback: string): string {
    const val = b[field];
    if (typeof val === "string" && val.trim()) return val.trim();
    return fallback;
  }

  return {
    brand_title: text("brand_title", d.brand_title),
    brand_heading: text("brand_heading", d.brand_heading),
    brand_subtitle: text("brand_subtitle", d.brand_subtitle),
    sign_in_title: text("sign_in_title", d.sign_in_title),
    sign_in_subtitle: text("sign_in_subtitle", d.sign_in_subtitle),
    google_button_text: text("google_button_text", d.google_button_text),
    apple_button_text: text("apple_button_text", d.apple_button_text),
    apple_note: text("apple_note", d.apple_note),
    magic_link_legend: text("magic_link_legend", d.magic_link_legend),
    magic_link_helper: text("magic_link_helper", d.magic_link_helper),
    magic_link_button: text("magic_link_button", d.magic_link_button),
    magic_link_sending: text("magic_link_sending", d.magic_link_sending),
    password_legend: text("password_legend", d.password_legend),
    password_button: text("password_button", d.password_button),
    password_signing_in: text("password_signing_in", d.password_signing_in),
    forgot_password_link: text("forgot_password_link", d.forgot_password_link),
  };
}
