/**
 * Email content types, defaults, and helpers. There is no live CMS — every
 * fetch* function resolves to defaults (or null) so callers stay
 * CMS-shaped if a backend ever returns again.
 */

import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { getOrgBranding } from "@playa-os/portal-data/config/org-branding";
import { BASE_DOMAIN } from "@playa-os/shared";

import type { EmailPreviewId } from "./preview-metadata";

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

export function getEmailBaseDefaults(campName?: string, contactEmail?: string): EmailBaseContent {
  const c = getCampBranding();
  // `campName`/`contactEmail` are the org's own values, resolved from the `organizations` row
  // by the caller. Without them every tenant renders the env-derived value, which is the
  // literal "Camp" in production — see getOrgBranding (PLA-1048/1101). Kept optional so
  // previews and the seed scripts, which have no org, still render.
  const name = campName ?? c.name;
  const resolvedContactEmail = contactEmail ?? c.contactEmail;
  // Brand/home footer link. Never fall back to `c.appUrl` — it resolves to the
  // internal `VERCEL_URL` when `NEXT_PUBLIC_APP_URL` is unset, which would leak
  // into every email footer (PLA-825). Default to the public brand host instead.
  const footerUrl = c.siteUrl || `https://${BASE_DOMAIN}`;
  return {
    logoImage: "",
    logoText: name,
    footerText: `${name} • Burning Man`,
    footerUrl,
    footerUrlText: (() => {
      try {
        return new URL(footerUrl).hostname;
      } catch {
        return "";
      }
    })(),
    noreplyText: `This email was sent from a no-reply address. Please do not reply directly to this message. If you have questions, reach out to ${resolvedContactEmail}.`,
    contactEmail: resolvedContactEmail,
  };
}

export function interpolateVariables(template: string, vars: Record<string, string | number>): string {
  return template.replaceAll(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (key in vars) return String(vars[key]);
    return match;
  });
}

export async function fetchEmailBaseContent(
  _version: "draft" | "published" = "published",
  orgId?: string,
): Promise<EmailBaseContent> {
  if (!orgId) return { ...getEmailBaseDefaults() };
  const branding = await getOrgBranding(orgId);
  return { ...getEmailBaseDefaults(branding.name, branding.contactEmail ?? undefined) };
}

export async function fetchEmailTemplateDraft(
  _templateId: EmailPreviewId,
  _defaults?: Partial<EmailTemplateContent>,
): Promise<EmailTemplateDraftResult | null> {
  return null;
}

export async function getEmailSendProps(
  _templateId: EmailPreviewId,
  _variables: Record<string, string>,
  options: { defaultSubject: string; orgId?: string },
): Promise<{ subject: string; baseContent: EmailBaseContent; templateContent: EmailTemplateContent | null }> {
  const baseContent = await fetchEmailBaseContent("published", options.orgId);
  return { subject: options.defaultSubject, baseContent, templateContent: null };
}
