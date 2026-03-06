"use server";

import { render } from "@react-email/components";

import { requires } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { EMAIL_PREVIEW_TEMPLATES } from "@/lib/email/preview-config";
import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { setupResendContactSync, syncAllContacts } from "@/lib/email/resend-contacts";
import { syncTemplatesToResend } from "@/lib/email/sync-templates";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";

import { eq } from "drizzle-orm";

/**
 * Admin bulk sync all contacts to Resend. Requires super_admin.
 */
export async function triggerContactSync() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();

      const profile = await db.query.profiles.findFirst({
        where: eq(profiles.id, user.id),
        columns: { role: true },
      });
      requires(profile?.role === "super_admin", "Super admin access required");

      return await syncAllContacts();
    },
    { action: "triggerContactSync" },
  );
}

/**
 * One-time setup: create contact properties and segments in Resend. Requires super_admin.
 */
export async function setupContactSync() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();

      const profile = await db.query.profiles.findFirst({
        where: eq(profiles.id, user.id),
        columns: { role: true },
      });
      requires(profile?.role === "super_admin", "Super admin access required");

      return await setupResendContactSync();
    },
    { action: "setupContactSync" },
  );
}

/**
 * Renders an email template to HTML for preview. Used by the template preview page.
 */
export async function getEmailPreviewHtml(templateId: EmailPreviewId): Promise<string | null> {
  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;
  const html = await render(template.getElement());
  return html;
}

export interface CmsPreviewResult {
  html: string;
  cmsAvailable: boolean;
  storyId: number | null;
  templateContent: import("@/lib/sanity/email-content").EmailTemplateContent | null;
  baseContent: import("@/lib/sanity/email-content").EmailBaseContent;
}

/**
 * Render email preview with CMS draft content. Used by the preview/[templateId] route.
 */
export async function getEmailCmsPreview(templateId: EmailPreviewId): Promise<CmsPreviewResult | null> {
  await requireAuth();

  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;

  const { fetchEmailBaseContent, fetchEmailTemplateDraft } = await import("@/lib/sanity/email-content");

  const [baseContent, templateDraft] = await Promise.all([
    fetchEmailBaseContent("draft"),
    fetchEmailTemplateDraft(templateId),
  ]);

  const html = await render(template.getElement({ baseContent }));

  return {
    html,
    cmsAvailable: templateDraft !== null,
    storyId: templateDraft?.storyId ?? null,
    templateContent: templateDraft?.content ?? null,
    baseContent,
  };
}

/**
 * Sync all email templates to Resend dashboard as reference copies. Requires super_admin role.
 */
export async function syncEmailTemplates() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();

      const profile = await db.query.profiles.findFirst({
        where: eq(profiles.id, user.id),
        columns: { role: true },
      });
      requires(profile?.role === "super_admin", "Super admin access required");

      return await syncTemplatesToResend();
    },
    { action: "syncEmailTemplates" },
  );
}
