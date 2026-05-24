"use server";

import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { requires } from "@playa-os/portal-data/contracts";
import { EMAIL_PREVIEW_TEMPLATES } from "@playa-os/portal-data/email/preview-config";
import type { EmailPreviewId } from "@playa-os/portal-data/email/preview-metadata";
import { setupResendContactSync, syncAllContacts } from "@playa-os/portal-data/email/resend-contacts";
import { syncTemplatesToResend } from "@playa-os/portal-data/email/sync-templates";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { requireAuth } from "@playa-os/portal-infra/errors/helpers";
import { render } from "@react-email/components";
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
  await requireAdminContext();

  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;
  const html = await render(template.getElement());
  return html;
}

export interface CmsPreviewResult {
  html: string;
  cmsAvailable: boolean;
  storyId: number | null;
  templateContent: import("@playa-os/portal-data/email/email-content").EmailTemplateContent | null;
  baseContent: import("@playa-os/portal-data/email/email-content").EmailBaseContent;
}

/**
 * Render email preview with CMS draft content. Used by the preview/[templateId] route.
 */
export async function getEmailCmsPreview(templateId: EmailPreviewId): Promise<CmsPreviewResult | null> {
  await requireAdminContext();

  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;

  const { fetchEmailBaseContent, fetchEmailTemplateDraft } = await import("@playa-os/portal-data/email/email-content");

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
