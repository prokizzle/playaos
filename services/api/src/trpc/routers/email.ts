import { emailTemplates } from "@playa-os/db/schema";
import { z } from "zod";

import { getEmailTemplateVariables } from "../lib/email-template-variables";
import { notImplementedOnFrozenTrpc } from "../not-implemented";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../trpc";

/**
 * Email router — admin email management, template sync, and CMS preview.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/email/actions.ts
 *   - src/app/(app)/(portal)/admin/content/emails/actions.ts
 */
export const emailRouter = router({
  triggerContactSync: adminProcedure.mutation(async () => {
    notImplementedOnFrozenTrpc("Resend syncAllContacts");
  }),

  setupContactSync: adminProcedure.mutation(async () => {
    notImplementedOnFrozenTrpc("Resend setupContactSync");
  }),

  getEmailPreviewHtml: protectedProcedure.input(z.object({ templateId: z.string() })).query(async () => {
    notImplementedOnFrozenTrpc("React Email template preview render");
  }),

  syncEmailTemplates: adminProcedure.mutation(async () => {
    notImplementedOnFrozenTrpc("Resend syncTemplatesToResend");
  }),

  saveEmailTemplate: adminProcedure
    .input(
      z.object({
        templateKey: z.string(),
        subject: z.string(),
        bodyRich: z.unknown(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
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

  getTemplateVariables: publicProcedure.input(z.object({ templateKey: z.string() })).query(async ({ input }) => {
    return getEmailTemplateVariables(input.templateKey);
  }),
});
