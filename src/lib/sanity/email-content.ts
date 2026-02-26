/**
 * Sanity-backed email content. Re-exports types and helpers; fetch functions use Sanity.
 * When Sanity has no doc or is unconfigured, returns defaults (base) or null (template).
 */

import { unstable_cache } from "next/cache";

import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";
import { richTextToHtml } from "./richtext";

// Re-export types and pure helpers from Storyblok (no fetch dependency)
export type {
  EmailBaseContent,
  EmailTemplateContent,
  EmailSendProps,
  EmailTemplateDraftResult,
} from "@/lib/storyblok/email-content";

export {
  getEmailBaseDefaults,
  interpolateVariables,
  interpolateTemplateContent,
  emailTemplateSlug,
  EMAIL_BASE_DEFAULTS,
} from "@/lib/storyblok/email-content";

import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { getEmailBaseDefaults, interpolateVariables } from "@/lib/storyblok/email-content";

// ---------------------------------------------------------------------------
// Sanity fetch: email base
// ---------------------------------------------------------------------------

const EMAIL_BASE_QUERY = `*[_type == "emailBase"][0]{
  logo_image,
  logo_text,
  footer_text,
  footer_url,
  footer_url_text,
  noreply_text,
  contact_email
}`;

async function fetchEmailBaseFromSanity(useDraft: boolean): Promise<EmailBaseContent | null> {
  if (!isSanityConfigured()) return null;
  try {
    const client = getClient(useDraft);
    const doc = await client.fetch<Record<string, string | null | undefined> | null>(EMAIL_BASE_QUERY);
    if (!doc) return null;
    const d = getEmailBaseDefaults();
    return {
      logoImage: typeof doc.logo_image === "string" ? doc.logo_image : "",
      logoText: (doc.logo_text ?? d.logoText).trim() || d.logoText,
      footerText: (doc.footer_text ?? d.footerText).trim() || d.footerText,
      footerUrl: (doc.footer_url ?? d.footerUrl).trim() || d.footerUrl,
      footerUrlText: (doc.footer_url_text ?? d.footerUrlText).trim() || d.footerUrlText,
      noreplyText: richTextToHtml(doc, "noreply_text", d.noreplyText),
      contactEmail: (doc.contact_email ?? d.contactEmail).trim() || d.contactEmail,
    };
  } catch (err) {
    logError(err, { action: "fetchEmailBaseContent", source: "sanity" });
    return null;
  }
}

const getCachedEmailBase = unstable_cache(
  () => fetchEmailBaseFromSanity(false),
  ["sanity", "emailBase"],
  { revalidate: 300 },
);

export async function fetchEmailBaseContent(version: "draft" | "published" = "published"): Promise<EmailBaseContent> {
  if (version === "draft") return (await fetchEmailBaseFromSanity(true)) ?? { ...getEmailBaseDefaults() };
  return (await getCachedEmailBase()) ?? { ...getEmailBaseDefaults() };
}

// ---------------------------------------------------------------------------
// Sanity fetch: email template (by templateId → document id/slug)
// ---------------------------------------------------------------------------

export async function fetchEmailTemplateContent(
  templateId: EmailPreviewId,
  _version: "draft" | "published" = "published",
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateContent | null> {
  if (!isSanityConfigured()) return null;
  const query = `*[_type == "emailTemplate" && templateId == $templateId][0]{
    subject, preview_text, heading, body, cta_text, cta_url, sign_off, sign_off_name
  }`;
  try {
    const client = getClient(false);
    const doc = await client.fetch<Record<string, string | null | undefined> | null>(query, { templateId });
    if (!doc) return null;
    const d: EmailTemplateContent = {
      subject: defaults?.subject ?? "",
      previewText: defaults?.previewText ?? "",
      heading: defaults?.heading ?? "",
      body: defaults?.body ?? "",
      ctaText: defaults?.ctaText ?? "",
      ctaUrl: defaults?.ctaUrl ?? "",
      signOff: defaults?.signOff ?? "",
      signOffName: defaults?.signOffName ?? "",
    };
    return {
      subject: (doc.subject ?? d.subject).trim() || d.subject,
      previewText: (doc.preview_text ?? d.previewText).trim() || d.previewText,
      heading: (doc.heading ?? d.heading).trim() || d.heading,
      body: richTextToHtml(doc, "body", d.body),
      ctaText: (doc.cta_text ?? d.ctaText).trim() || d.ctaText,
      ctaUrl: (doc.cta_url ?? d.ctaUrl).trim() || d.ctaUrl,
      signOff: (doc.sign_off ?? d.signOff).trim() || d.signOff,
      signOffName: (doc.sign_off_name ?? d.signOffName).trim() || d.signOffName,
    };
  } catch (err) {
    logError(err, { action: "fetchEmailTemplateContent", source: "sanity", extra: { templateId } });
    return null;
  }
}

export interface EmailTemplateDraftResult {
  content: EmailTemplateContent;
  storyId: number;
}

export async function fetchEmailTemplateDraft(
  templateId: EmailPreviewId,
  defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateDraftResult | null> {
  const content = await fetchEmailTemplateContent(templateId, "draft", defaults);
  if (!content) return null;
  return { content, storyId: 0 };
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
