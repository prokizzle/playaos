"use server";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { emailTemplates } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export const TEMPLATE_VARIABLES: Record<string, string[]> = {
  member_approved: ["member_name", "camp_name", "portal_url"],
  payment_received: ["member_name", "camp_name", "amount", "payment_date"],
  shift_reminder: ["member_name", "shift_name", "shift_date", "shift_time"],
  document_ready: ["member_name", "document_name", "sign_url"],
};

export async function saveEmailTemplate(templateKey: string, subject: string, bodyRich: unknown) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();

      await db
        .insert(emailTemplates)
        .values({
          orgId,
          templateKey,
          subject,
          // biome-ignore lint/suspicious/noExplicitAny: Tiptap JSON is untyped
          bodyRich: bodyRich as any,
          updatedBy: profileId,
        })
        .onConflictDoUpdate({
          target: [emailTemplates.orgId, emailTemplates.templateKey],
          set: {
            subject,
            // biome-ignore lint/suspicious/noExplicitAny: Tiptap JSON is untyped
            bodyRich: bodyRich as any,
            updatedBy: profileId,
          },
        });
    },
    { action: "saveEmailTemplate" },
  );
}

export async function getTemplateVariables(templateKey: string): Promise<string[]> {
  return TEMPLATE_VARIABLES[templateKey] ?? [];
}
