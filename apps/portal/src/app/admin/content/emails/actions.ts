"use server";

import { dbAdmin } from "@playa-os/db/client";
import { emailTemplates } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { toTiptapJSON } from "@/lib/tiptap-content";

export const TEMPLATE_VARIABLES: Record<string, string[]> = {
  member_approved: ["member_name", "camp_name", "portal_url"],
  payment_received: ["member_name", "camp_name", "amount", "payment_date"],
  shift_reminder: ["member_name", "shift_name", "shift_date", "shift_time"],
  document_ready: ["member_name", "document_name", "sign_url"],
};

export async function saveEmailTemplate(templateKey: string, subject: string, bodyRich: unknown) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      if (!TEMPLATE_VARIABLES[templateKey]) {
        throw new ValidationError(`Unknown email template: ${templateKey}`);
      }

      // jsonb NOT NULL — coerce null/undefined via the shared TipTap adapter.
      const bodyJson = toTiptapJSON(bodyRich);

      await dbAdmin
        .insert(emailTemplates)
        .values({
          orgId,
          templateKey,
          subject,
          bodyRich: bodyJson,
          updatedBy: profileId,
        })
        .onConflictDoUpdate({
          target: [emailTemplates.orgId, emailTemplates.templateKey],
          set: {
            subject,
            bodyRich: bodyJson,
            updatedBy: profileId,
          },
        });
    },
    { action: "saveEmailTemplate" },
  );
}

export async function getTemplateVariables(templateKey: string): Promise<string[]> {
  await requireAdminContext();
  return TEMPLATE_VARIABLES[templateKey] ?? [];
}
