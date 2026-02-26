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

import { unstable_cache } from "next/cache";

import { getCampBranding } from "@/config/camp";
import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { logError, logWarning } from "@/lib/errors/logger";

/** Minimal richtext/string to HTML (no @storyblok/react). Plain string → wrap in <p>; otherwise fallback. */
function blokRichText(blok: Record<string, unknown>, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) {
    const escape = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    return `<p>${escape(val.trim())}</p>`;
  }
  return `<p>${String(fallback).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")}</p>`;
}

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
  /** Closing line, e.g., "See you on the playa! 🌵" */
  signOff: string;
  /** Attribution name, e.g. "The Camp Team" */
  signOffName: string;
}

// ---------------------------------------------------------------------------
// Storyblok story shapes
// ---------------------------------------------------------------------------

interface StoryblokEmailStory {
  id: number;
  content: {
    body?: EmailBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty or unavailable)
// ---------------------------------------------------------------------------

export function getEmailBaseDefaults(): EmailBaseContent {
  const c = getCampBranding();
  return {
    logoImage: "",
    logoText: c.name,
    footerText: `${c.name} \u2022 Burning Man`,
    footerUrl: c.siteUrl || c.appUrl,
    footerUrlText: c.siteUrl ? (() => { try { return new URL(c.siteUrl).hostname; } catch { return ""; } })() : "",
    noreplyText: `This email was sent from a no-reply address. Please do not reply directly to this message. If you have questions, reach out to ${c.contactEmail}.`,
    contactEmail: c.contactEmail,
  };
}

/** @deprecated Use getEmailBaseDefaults() for config-driven defaults */
export const EMAIL_BASE_DEFAULTS: EmailBaseContent = {
  logoImage: "",
  logoText: "Camp",
  footerText: "Camp \u2022 Burning Man",
  footerUrl: "",
  footerUrlText: "",
  noreplyText:
    "This email was sent from a no-reply address. Please do not reply directly to this message. If you have questions, reach out to info@example.com.",
  contactEmail: "info@example.com",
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
  const defaults = getEmailBaseDefaults();
  if (!blok) return { ...defaults };

  return {
    logoImage: assetUrl(blok, "logo_image"),
    logoText: text(blok, "logo_text", defaults.logoText),
    footerText: text(blok, "footer_text", defaults.footerText),
    footerUrl: text(blok, "footer_url", defaults.footerUrl),
    footerUrlText: text(blok, "footer_url_text", defaults.footerUrlText),
    noreplyText: blokRichText(blok, "noreply_text", defaults.noreplyText),
    contactEmail: text(blok, "contact_email", defaults.contactEmail),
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

const BASE_SLUG = "emails/base";
const TEMPLATE_SLUG_PREFIX = "emails/";

/** Map EmailPreviewId to Storyblok story slug */
export function emailTemplateSlug(templateId: EmailPreviewId): string {
  return `${TEMPLATE_SLUG_PREFIX}${templateId.replace(/_/g, "-")}`;
}

// ---------------------------------------------------------------------------
// Fetch functions
// ---------------------------------------------------------------------------

let warnedMissingToken = false;

async function fetchStory<T extends { id: number; content: Record<string, unknown> }>(
  slug: string,
  version: "draft" | "published",
): Promise<T | null> {
  const token = process.env.NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN;
  if (!token) {
    if (!warnedMissingToken) {
      warnedMissingToken = true;
      logWarning("NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN is not set — email CMS content disabled", {
        action: "fetchEmailStory",
      });
    }
    return null;
  }

  try {
    const { getStoryblokApi } = await import("@/lib/storyblok");
    const api = getStoryblokApi();
    const { data } = await api.get(`cdn/stories/${slug}`, {
      version,
      cv: version === "draft" ? Date.now() : undefined,
    });
    const story = data?.story;
    if (!story?.content) return null;
    return { id: story.id, content: story.content } as T;
  } catch (err) {
    // 404 is expected for templates not yet created in Storyblok
    const is404 = err instanceof Error && err.message.includes("404");
    if (is404) {
      logWarning(`Storyblok story "${slug}" not found — using hardcoded defaults`, {
        action: "fetchEmailStory",
        extra: { slug, version },
      });
    } else {
      logError(err, {
        action: "fetchEmailStory",
        extra: { slug, version },
      });
    }
    return null;
  }
}

function findBlok(story: { content: Record<string, unknown> }, componentName: string): EmailBlok | null {
  const body = story.content.body;
  if (Array.isArray(body)) {
    const blok = body.find((b: EmailBlok) => b.component === componentName);
    if (blok) return blok as EmailBlok;
  }
  // Fallback: check if the content itself has the fields (flat story structure)
  if (story.content.component === componentName) {
    return story.content as unknown as EmailBlok;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Public fetch API
// ---------------------------------------------------------------------------

/**
 * Fetch shared email base content (header/footer) from Storyblok.
 * Returns null on error — callers should fall back to getEmailBaseDefaults().
 */
async function fetchEmailBaseStory(version: "draft" | "published"): Promise<EmailBaseContent | null> {
  const story = await fetchStory<StoryblokEmailStory>(BASE_SLUG, version);
  if (!story) return null;
  const blok = findBlok(story, EMAIL_BLOCK_NAMES.base);
  return resolveEmailBaseContent(blok);
}

const getCachedEmailBase = unstable_cache(() => fetchEmailBaseStory("published"), ["storyblok", "email-base"], {
  revalidate: 300, // 5 minutes
});

/**
 * Get email base content. Returns defaults if Storyblok is unavailable.
 */
export async function fetchEmailBaseContent(version: "draft" | "published" = "published"): Promise<EmailBaseContent> {
  if (version === "draft") {
    return (await fetchEmailBaseStory("draft")) ?? { ...getEmailBaseDefaults() };
  }
  return (await getCachedEmailBase()) ?? { ...getEmailBaseDefaults() };
}

/**
 * Fetch email template content from Storyblok by template ID.
 * Returns null if the story doesn't exist or Storyblok is unavailable.
 * Callers should fall back to hardcoded template content.
 */
async function fetchEmailTemplateStory(
  templateId: EmailPreviewId,
  version: "draft" | "published",
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateContent | null> {
  const slug = emailTemplateSlug(templateId);
  const story = await fetchStory<StoryblokEmailStory>(slug, version);
  if (!story) return null;
  const blok = findBlok(story, EMAIL_BLOCK_NAMES.template);
  return resolveEmailTemplateContent(blok, defaults);
}

function makeCachedTemplateFetcher(templateId: EmailPreviewId) {
  return unstable_cache(
    () => fetchEmailTemplateStory(templateId, "published"),
    ["storyblok", "email-template", templateId],
    { revalidate: 300 },
  );
}

// Cache of cached fetchers — one per template ID
const templateFetcherCache = new Map<string, ReturnType<typeof makeCachedTemplateFetcher>>();

/**
 * Get email template content. Returns null if unavailable.
 *
 * @param templateId - The EmailPreviewId matching the template
 * @param version - "draft" for Visual Editor preview, "published" for production
 * @param defaults - Fallback values for missing fields (typically from hardcoded template)
 */
export async function fetchEmailTemplateContent(
  templateId: EmailPreviewId,
  version: "draft" | "published" = "published",
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateContent | null> {
  if (version === "draft") {
    return fetchEmailTemplateStory(templateId, "draft", defaults);
  }

  // Memoize the unstable_cache wrapper per templateId
  let fetcher = templateFetcherCache.get(templateId);
  if (!fetcher) {
    fetcher = makeCachedTemplateFetcher(templateId);
    templateFetcherCache.set(templateId, fetcher);
  }
  return fetcher();
}

// ---------------------------------------------------------------------------
// Preview-specific fetch (returns content + story ID in one call)
// ---------------------------------------------------------------------------

export interface EmailTemplateDraftResult {
  content: EmailTemplateContent;
  storyId: number;
}

/**
 * Fetch draft template content AND the story ID in a single API call.
 * Used by the preview route to avoid a redundant second fetch for the Storyblok bridge.
 */
export async function fetchEmailTemplateDraft(
  templateId: EmailPreviewId,
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateDraftResult | null> {
  const slug = emailTemplateSlug(templateId);
  const story = await fetchStory<StoryblokEmailStory>(slug, "draft");
  if (!story) return null;
  const blok = findBlok(story, EMAIL_BLOCK_NAMES.template);
  return {
    content: resolveEmailTemplateContent(blok, defaults),
    storyId: story.id,
  };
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
 * Fetch base + template content for sending an email. Use at send time to get
 * subject (with variable interpolation) and content to pass to the template component.
 * When Storyblok is unavailable, templateContent is null and subject falls back to defaultSubject.
 */
export async function getEmailSendProps(
  templateId: EmailPreviewId,
  variables: Record<string, string>,
  options: { defaultSubject: string },
): Promise<EmailSendProps> {
  const [baseContent, templateContent] = await Promise.all([
    fetchEmailBaseContent("published"),
    fetchEmailTemplateContent(templateId, "published"),
  ]);
  const subject =
    templateContent?.subject != null && templateContent.subject.trim() !== ""
      ? interpolateVariables(templateContent.subject, variables)
      : options.defaultSubject;
  return { subject, baseContent, templateContent };
}
