import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { emailTemplates } from "../../../../../packages/db/src/schema/schema.js";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../trpc.js";

// ── Template variable definitions (ported from admin/content/emails/actions.ts) ──
const TEMPLATE_VARIABLES: Record<string, string[]> = {
  member_approved: ["member_name", "camp_name", "portal_url"],
  payment_received: ["member_name", "camp_name", "amount", "payment_date"],
  shift_reminder: ["member_name", "shift_name", "shift_date", "shift_time"],
  document_ready: ["member_name", "document_name", "sign_url"],
};

/**
 * Email router — admin email management, template sync, and CMS preview.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/email/actions.ts
 *   - src/app/(app)/(portal)/admin/content/emails/actions.ts
 */
export const emailRouter = router({
  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/email/actions.ts
  // ---------------------------------------------------------------------------

  /** Bulk sync all contacts to Resend. Requires super_admin. */
  triggerContactSync: adminProcedure
    // TODO: Requires Resend integration — syncAllContacts()
    .mutation(async () => {
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Resend integration for contact sync",
      });
    }),

  /** One-time setup: create contact properties and segments in Resend. Requires super_admin. */
  setupContactSync: adminProcedure
    // TODO: Requires Resend integration — setupResendContactSync()
    .mutation(async () => {
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Resend integration for contact sync setup",
      });
    }),

  /** Renders an email template to HTML for preview. */
  getEmailPreviewHtml: protectedProcedure
    // TODO: Requires React Email rendering — render(template.getElement())
    .input(z.object({ templateId: z.string() }))
    .query(async () => {
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires React Email rendering integration",
      });
    }),

  /** Render email preview with CMS draft content. */
  getEmailCmsPreview: protectedProcedure
    // TODO: Requires Storyblok CMS integration — fetchEmailTemplateDraft()
    .input(z.object({ templateId: z.string() }))
    .query(async () => {
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires CMS (Storyblok) integration for email preview",
      });
    }),

  /** Sync all email templates to Resend dashboard. Requires super_admin. */
  syncEmailTemplates: adminProcedure
    // TODO: Requires Resend integration — syncTemplatesToResend()
    .mutation(async () => {
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Resend integration for template sync",
      });
    }),

  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/content/emails/actions.ts
  // ---------------------------------------------------------------------------

  /** Save (upsert) an email template with rich body content. */
  saveEmailTemplate: adminProcedure
    .input(
      z.object({
        templateKey: z.string(),
        subject: z.string(),
        bodyRich: z.unknown(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .insert(emailTemplates)
        .values({
          orgId: ctx.orgId,
          templateKey: input.templateKey,
          subject: input.subject,
          bodyRich: input.bodyRich as Record<string, unknown>,
          updatedBy: ctx.profileId,
        })
        .onConflictDoUpdate({
          target: [emailTemplates.orgId, emailTemplates.templateKey],
          set: {
            subject: input.subject,
            bodyRich: input.bodyRich as Record<string, unknown>,
            updatedBy: ctx.profileId,
          },
        });
    }),

  /** Get available template variables for a given template key. */
  getTemplateVariables: publicProcedure.input(z.object({ templateKey: z.string() })).query(async ({ input }) => {
    return TEMPLATE_VARIABLES[input.templateKey] ?? [];
  }),
});
