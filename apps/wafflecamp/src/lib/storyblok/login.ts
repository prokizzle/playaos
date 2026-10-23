/**
 * Storyblok content for the Login Page (/login).
 * All fields are optional; app falls back to in-code defaults when empty.
 */

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const LOGIN_BLOCK_NAMES = {
  hero: "login_hero",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface LoginBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface LoginStory {
  id: number;
  content: {
    sections?: LoginBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const LOGIN_DEFAULTS = {
  hero: {
    brand_title: "Waffles & House",
    brand_heading: "Hello again",
    brand_subtitle: "Sign in to your account to continue",
    sign_in_title: "Sign in",
    sign_in_subtitle: "Sign in to your account to continue.",
    google_button_text: "Continue with Google",
    apple_button_text: "Sign in with Apple",
    apple_note: "",
    magic_link_legend: "Email me a sign-in code",
    magic_link_helper: "Enter your email and we'll send you a 6-digit code. No password needed.",
    magic_link_button: "Send code",
    magic_link_sending: "Sending\u2026",
    password_legend: "Sign in with password",
    password_button: "Sign in",
    password_signing_in: "Signing in\u2026",
    forgot_password_link: "Forgot password?",
  },
} as const;

// ---------------------------------------------------------------------------
// Exported getter — returns null (callers fall back to *_DEFAULTS)
// ---------------------------------------------------------------------------

export async function getLoginStory(_version: "draft" | "published"): Promise<LoginStory | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Resolved content type (passed from server to client)
// ---------------------------------------------------------------------------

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

/**
 * Resolve a LoginBlok (or null) into a plain content object.
 * Safe to serialize and pass from server component to client component.
 */
export function resolveLoginContent(blok: LoginBlok | null | undefined): LoginContent {
  const d = LOGIN_DEFAULTS.hero;
  if (!blok) return { ...d };

  function text(field: string, fallback: string): string {
    const val = blok?.[field];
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
