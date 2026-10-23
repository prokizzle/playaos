/**
 * Storyblok content for email templates.
 *
 * Two content types:
 * 1. `email_base` (singleton) — shared header/footer content for all emails
 * 2. `email_template` (per-template) — subject, heading, body, CTA, sign-off
 *
 * Body and noreply_text are richtext fields rendered to HTML via `blokRichText()`.
 * The HTML strings support {{variable}} interpolation. Callers must sanitize
 * before rendering (see `renderCmsBody()` in `render-cms-body.tsx`).
 *
 * Variables use mustache-style `{{variableName}}` syntax.
 */

import type { EmailPreviewId } from "@/lib/email/preview-metadata";

import { blokRichText } from "./richtext";

// ---------------------------------------------------------------------------
// Storyblok block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const EMAIL_BLOCK_NAMES = {
  base: "email_base",
  template: "email_template",
} as const;

// ---------------------------------------------------------------------------
// Storyblok blok shape (flexible field access)
// ---------------------------------------------------------------------------

export interface EmailBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Resolved content types (safe to serialize and pass around)
// ---------------------------------------------------------------------------

export interface EmailBaseContent {
  /** Logo image URL from Storyblok asset field (empty string = no image, use logoText) */
  logoImage: string;
  logoText: string;
  footerText: string;
  footerUrl: string;
  footerUrlText: string;
  /** No-reply disclaimer — HTML string from richtext field */
  noreplyText: string;
  contactEmail: string;
  /** Signed unsubscribe URL for this recipient. When set, shows unsubscribe link in footer. */
  unsubscribeUrl?: string;
}

export interface EmailTemplateContent {
  /** Email subject line — supports {{variable}} interpolation */
  subject: string;
  /** Inbox preview/preheader text — supports {{variable}} interpolation */
  previewText: string;
  /** Main heading displayed at top of email body */
  heading: string;
  /** Main body copy — HTML string from richtext field, supports {{variable}} */
  body: string;
  /** CTA button label (empty string = no button) */
  ctaText: string;
  /** CTA button URL — supports {{variable}} interpolation */
  ctaUrl: string;
  /** Closing line, e.g., "See you on the playa!" */
  signOff: string;
  /** Attribution name, e.g., "The Waffles & House Team" */
  signOffName: string;
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty or unavailable)
// ---------------------------------------------------------------------------

export const EMAIL_BASE_DEFAULTS: EmailBaseContent = {
  logoImage: "https://a.storyblok.com/f/290481813731719/1500x432/11b514a0af/wafflecamp-logo.png",
  logoText: "Waffles & House",
  footerText: "Waffles & House Theme Camp \u2022 Burning Man",
  footerUrl: "https://wafflecamp.com",
  footerUrlText: "wafflecamp.com",
  noreplyText:
    'This email was sent by Waffles & House. If you have questions, reach out to <a href="mailto:info@wafflecamp.com">info@wafflecamp.com</a>.',
  contactEmail: "info@wafflecamp.com",
};

export const EMAIL_TEMPLATE_DEFAULTS: EmailTemplateContent = {
  subject: "",
  previewText: "",
  heading: "",
  body: "",
  ctaText: "",
  ctaUrl: "",
  signOff: "",
  signOffName: "",
};

// ---------------------------------------------------------------------------
// Field extraction helpers
// ---------------------------------------------------------------------------

function text(blok: EmailBlok | null | undefined, field: string, fallback: string): string {
  if (!blok) return fallback;
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}

/** Extract CDN URL from a Storyblok asset field. Returns empty string if no image. */
function assetUrl(blok: EmailBlok | null | undefined, field: string): string {
  if (!blok) return "";
  const val = blok[field];
  if (typeof val === "object" && val !== null && "filename" in val) {
    const filename = (val as { filename: string }).filename;
    return typeof filename === "string" ? filename : "";
  }
  // Also handle plain string (e.g. from older data or manual entry)
  if (typeof val === "string" && val.startsWith("http")) return val;
  return "";
}

// ---------------------------------------------------------------------------
// Resolve functions
// ---------------------------------------------------------------------------

export function resolveEmailBaseContent(blok: EmailBlok | null | undefined): EmailBaseContent {
  if (!blok) return { ...EMAIL_BASE_DEFAULTS };

  return {
    logoImage: assetUrl(blok, "logo_image"),
    logoText: text(blok, "logo_text", EMAIL_BASE_DEFAULTS.logoText),
    footerText: text(blok, "footer_text", EMAIL_BASE_DEFAULTS.footerText),
    footerUrl: text(blok, "footer_url", EMAIL_BASE_DEFAULTS.footerUrl),
    footerUrlText: text(blok, "footer_url_text", EMAIL_BASE_DEFAULTS.footerUrlText),
    noreplyText: blokRichText(blok, "noreply_text", EMAIL_BASE_DEFAULTS.noreplyText),
    contactEmail: text(blok, "contact_email", EMAIL_BASE_DEFAULTS.contactEmail),
  };
}

export function resolveEmailTemplateContent(
  blok: EmailBlok | null | undefined,
  defaults: Partial<EmailTemplateContent> = {},
): EmailTemplateContent {
  const d: EmailTemplateContent = {
    subject: defaults.subject ?? "",
    previewText: defaults.previewText ?? "",
    heading: defaults.heading ?? "",
    body: defaults.body ?? "",
    ctaText: defaults.ctaText ?? "",
    ctaUrl: defaults.ctaUrl ?? "",
    signOff: defaults.signOff ?? "",
    signOffName: defaults.signOffName ?? "",
  };

  if (!blok) return d;

  return {
    subject: text(blok, "subject", d.subject),
    previewText: text(blok, "preview_text", d.previewText),
    heading: text(blok, "heading", d.heading),
    body: blokRichText(blok, "body", d.body),
    ctaText: text(blok, "cta_text", d.ctaText),
    ctaUrl: text(blok, "cta_url", d.ctaUrl),
    signOff: text(blok, "sign_off", d.signOff),
    signOffName: text(blok, "sign_off_name", d.signOffName),
  };
}

// ---------------------------------------------------------------------------
// Variable interpolation
// ---------------------------------------------------------------------------

/**
 * Replace `{{variableName}}` placeholders in text with values from the vars map.
 * Unresolved placeholders are left as-is (visible in previews, harmless in prod).
 */
export function interpolateVariables(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (key in vars) return String(vars[key]);
    return match;
  });
}

/**
 * Interpolate all string fields in an EmailTemplateContent object.
 * Returns a new object — does not mutate the original.
 */
export function interpolateTemplateContent(
  content: EmailTemplateContent,
  vars: Record<string, string | number>,
): EmailTemplateContent {
  return {
    subject: interpolateVariables(content.subject, vars),
    previewText: interpolateVariables(content.previewText, vars),
    heading: interpolateVariables(content.heading, vars),
    body: interpolateVariables(content.body, vars),
    ctaText: interpolateVariables(content.ctaText, vars),
    ctaUrl: interpolateVariables(content.ctaUrl, vars),
    signOff: interpolateVariables(content.signOff, vars),
    signOffName: interpolateVariables(content.signOffName, vars),
  };
}

// ---------------------------------------------------------------------------
// Story slug conventions
// ---------------------------------------------------------------------------

const TEMPLATE_SLUG_PREFIX = "emails/";

/** Map EmailPreviewId to Storyblok story slug */
export function emailTemplateSlug(templateId: EmailPreviewId): string {
  return `${TEMPLATE_SLUG_PREFIX}${templateId.replace(/_/g, "-")}`;
}

// ---------------------------------------------------------------------------
// Public fetch API — returns defaults directly (no Storyblok fetch)
// ---------------------------------------------------------------------------

/**
 * Get email base content. Returns defaults directly.
 */
export async function fetchEmailBaseContent(_version: "draft" | "published" = "published"): Promise<EmailBaseContent> {
  return { ...EMAIL_BASE_DEFAULTS };
}

/**
 * Get email template content. Returns null (callers fall back to hardcoded template content).
 */
export async function fetchEmailTemplateContent(
  _templateId: EmailPreviewId,
  _version: "draft" | "published" = "published",
  _defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateContent | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Preview-specific fetch — returns defaults
// ---------------------------------------------------------------------------

export interface EmailTemplateDraftResult {
  content: EmailTemplateContent;
  storyId: number;
}

/**
 * Returns null — no Storyblok draft fetch.
 */
export async function fetchEmailTemplateDraft(
  _templateId: EmailPreviewId,
  _defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateDraftResult | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Send-time helper (base + template content for building the email)
// ---------------------------------------------------------------------------

export interface EmailSendProps {
  subject: string;
  baseContent: EmailBaseContent;
  templateContent: EmailTemplateContent | null;
}

/**
 * Get base + template content for sending an email.
 * Returns defaults for base content, null for template content,
 * and falls back to defaultSubject.
 */
export async function getEmailSendProps(
  _templateId: EmailPreviewId,
  _variables: Record<string, string>,
  options: { defaultSubject: string; memberId?: string },
): Promise<EmailSendProps> {
  let baseContent: EmailBaseContent = { ...EMAIL_BASE_DEFAULTS };

  if (options.memberId) {
    try {
      const { withUnsubscribeUrl } = await import("@/lib/email/unsubscribe");
      const enriched = await withUnsubscribeUrl(baseContent, options.memberId);
      if (enriched) baseContent = enriched;
    } catch {
      // Unsubscribe module failure should not block email sending
    }
  }

  return {
    subject: options.defaultSubject,
    baseContent,
    templateContent: null,
  };
}

// ---------------------------------------------------------------------------
// Preview helpers — return defaults
// ---------------------------------------------------------------------------

export interface EmailPreviewProps {
  baseContent: EmailBaseContent;
  templateContent: EmailTemplateContent;
  storyId: number | null;
}

/**
 * Returns default preview props (no Storyblok fetch).
 */
export async function getEmailPreviewProps(
  _templateId: EmailPreviewId,
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailPreviewProps> {
  return {
    baseContent: { ...EMAIL_BASE_DEFAULTS },
    templateContent: { ...EMAIL_TEMPLATE_DEFAULTS, ...defaults },
    storyId: null,
  };
}

/**
 * Returns default preview draft props (no Storyblok fetch).
 */
export async function getEmailPreviewDraftProps(
  _templateId: EmailPreviewId,
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailPreviewProps> {
  return {
    baseContent: { ...EMAIL_BASE_DEFAULTS },
    templateContent: { ...EMAIL_TEMPLATE_DEFAULTS, ...defaults },
    storyId: null,
  };
}
