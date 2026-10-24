"use server";

import type { AdminNotificationPrefs, MemberPreferences } from "@playaos/api-client";
import { z } from "zod";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { requirePlayaosMember } from "@/lib/playaos/request";

const patchSchema = z
  .object({
    emailMarketingOptIn: z.boolean().optional(),
    adminNotifications: z
      .object({
        applications: z.boolean().optional(),
        payments: z.boolean().optional(),
        shifts: z.boolean().optional(),
        logistics: z.boolean().optional(),
        shiftCoverageAlerts: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export async function loadMemberPreferences(): Promise<Result<MemberPreferences>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      return domains.preferences.get(member.id);
    },
    { action: "loadMemberPreferences" },
  );
}
export async function saveMemberPreferences(patch: {
  emailMarketingOptIn?: boolean;
  adminNotifications?: Partial<AdminNotificationPrefs>;
}): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = patchSchema.safeParse(patch);
      if (!parsed.success)
        throw new ActionError(parsed.error.issues[0]?.message ?? "Invalid preferences", "VALIDATION");
      const input = parsed.data;
      const { domains, member } = await requirePlayaosMember();
      await domains.preferences.update(member.id, input);
      invalidate.memberProfile();
      if (input.emailMarketingOptIn !== undefined)
        track(member.id, EVENTS.COMMUNICATION_PREFERENCES_UPDATED, { emailMarketingOptIn: input.emailMarketingOptIn });
    },
    { action: "saveMemberPreferences" },
  );
}
