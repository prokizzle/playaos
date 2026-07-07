"use server";

import { dbAdmin } from "@playa-os/db/client";
import { emailRetries } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EMAIL_PREVIEW_TEMPLATES } from "@playa-os/portal-data/email/preview-config";
import type { EmailPreviewId } from "@playa-os/portal-data/email/preview-metadata";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { render } from "@react-email/components";
import { and, eq, inArray } from "drizzle-orm";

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

// ── Email retry actions (PLA-722 Slices 4+5) ──────────────────────

/**
 * Retry a single failed email delivery by resetting its next_retry_at to now.
 * Only actionable for entries with status = pending or soft_bounced.
 */
export async function retryEmail(emailRetryId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const updated = await dbAdmin
        .update(emailRetries)
        .set({
          nextRetryAt: new Date().toISOString(),
          status: "pending",
          updatedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(emailRetries.id, emailRetryId),
            eq(emailRetries.orgId, orgId),
            inArray(emailRetries.status, ["pending", "soft_bounced"]),
          ),
        )
        .returning({ id: emailRetries.id });

      if (updated.length === 0) {
        throw new ValidationError("Retry not found or not retryable");
      }
    },
    { action: "retryEmail" },
  );
}

/**
 * Bulk-retry all pending retries for an org. Resets their next_retry_at
 * to now so the next cron run picks them up immediately.
 * Only resets pending/soft_bounced — never re-queues dead or suppressed.
 */
export async function retryAllFailed() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const result = await dbAdmin
        .update(emailRetries)
        .set({
          nextRetryAt: new Date().toISOString(),
          status: "pending",
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(emailRetries.orgId, orgId), inArray(emailRetries.status, ["pending", "soft_bounced"])))
        .returning({ id: emailRetries.id });

      return { count: result.length };
    },
    { action: "retryAllFailed" },
  );
}
