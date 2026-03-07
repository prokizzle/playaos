/**
 * Email content types, defaults, and helpers.
 * Sanity removed — fetch functions return defaults (no CMS connected).
 */

import { getCampBranding } from "@/config/camp";
import type { EmailPreviewId } from "@/lib/email/preview-metadata";

// ---------------------------------------------------------------------------
// Types and helpers (CMS-agnostic)
// ---------------------------------------------------------------------------

export interface EmailBaseContent {
  logoImage: string;
  logoText: string;
  footerText: string;
  footerUrl: string;
  footerUrlText: string;
  noreplyText: string;
  contactEmail: string;
}

export interface EmailTemplateContent {
  subject: string;
  previewText: string;
  heading: string;
  body: string;
  ctaText: string;
  ctaUrl: string;
  signOff: string;
  signOffName: string;
}

export interface EmailSendProps {
  subject: string;
  baseContent: EmailBaseContent;
  templateContent: EmailTemplateContent | null;
}

export interface EmailTemplateDraftResult {
  content: EmailTemplateContent;
  storyId: number;
}

export function getEmailBaseDefaults(): EmailBaseContent {
  const c = getCampBranding();
  return {
    logoImage: "",
    logoText: c.name,
    footerText: `${c.name} \u2022 Burning Man`,
    footerUrl: c.siteUrl || c.appUrl,
    footerUrlText: c.siteUrl
      ? (() => {
          try {
            return new URL(c.siteUrl).hostname;
          } catch {
            return "";
          }
        })()
      : "",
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

export function interpolateVariables(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (key in vars) return String(vars[key]);
    return match;
  });
}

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

const TEMPLATE_SLUG_PREFIX = "emails/";

export function emailTemplateSlug(templateId: EmailPreviewId): string {
  return `${TEMPLATE_SLUG_PREFIX}${templateId.replace(/_/g, "-")}`;
}

// ---------------------------------------------------------------------------
// Fetch (always returns defaults — no CMS connected)
// ---------------------------------------------------------------------------

export async function fetchEmailBaseContent(_version: "draft" | "published" = "published"): Promise<EmailBaseContent> {
  return { ...getEmailBaseDefaults() };
}

export async function fetchEmailTemplateContent(
  _templateId: EmailPreviewId,
  _version: "draft" | "published" = "published",
  _defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateContent | null> {
  return null;
}

export async function fetchEmailTemplateDraft(
  _templateId: EmailPreviewId,
  _defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateDraftResult | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Send-time helper
// ---------------------------------------------------------------------------

export async function getEmailSendProps(
  templateId: EmailPreviewId,
  variables: Record<string, string>,
  options: { defaultSubject: string },
): Promise<{ subject: string; baseContent: EmailBaseContent; templateContent: EmailTemplateContent | null }> {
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
