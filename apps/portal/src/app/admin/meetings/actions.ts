"use server";

import { dbAdmin } from "@playa-os/db/client";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { createMeeting as createMeetingRecord, deactivateMeeting } from "@playa-os/portal-data/meetings";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

const TARGET_GROUP_VALUES = ["all_members", "admins", "virgin_burners"] as const;
type TargetGroup = (typeof TARGET_GROUP_VALUES)[number];

const dateOptionsSchema = z.array(
  z.object({
    starts_at: z.string().min(1),
    ends_at: z.string().nullish(),
    location: z.string().nullish(),
  }),
);

export async function createMeeting(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      const dateOptionsJson = (formData.get("date_options") as string | null) ?? "[]";
      let parsedOptions: z.infer<typeof dateOptionsSchema>;
      try {
        parsedOptions = dateOptionsSchema.parse(JSON.parse(dateOptionsJson));
      } catch {
        throw new ValidationError("Invalid date_options JSON");
      }

      const targetGroupRaw = (formData.get("target_group") as string | null) ?? "all_members";
      if (!(TARGET_GROUP_VALUES as readonly string[]).includes(targetGroupRaw)) {
        throw new ValidationError(`Invalid target_group: ${targetGroupRaw}`);
      }
      const targetGroup = targetGroupRaw as TargetGroup;

      const result = await createMeetingRecord({
        db: dbAdmin,
        orgId,
        profileId,
        data: {
          title: (formData.get("title") as string | null) ?? "",
          description: (formData.get("description") as string | null) ?? null,
          isMandatory: formData.get("is_mandatory") === "on",
          targetGroup,
          dateOptions: parsedOptions.map((option) => ({
            startsAt: option.starts_at,
            endsAt: option.ends_at || null,
            location: option.location || null,
          })),
        },
      });

      if (!result.ok) {
        if (result.code === "conflict") throw new ConflictError(result.error);
        throw new ValidationError(result.error);
      }

      invalidate.adminMeetings();
      invalidate.memberMeetings();
      track(profileId, EVENTS.MEETING_CREATED, { meetingId: result.value.id }).catch(() => undefined);
    },
    { action: "createMeeting" },
  );
}

export async function deleteMeeting(meetingId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const result = await deactivateMeeting({ db: dbAdmin, orgId, meetingId });
      if (!result.ok) throw new NotFoundError("Meeting");

      invalidate.adminMeetings();
      invalidate.memberMeetings();
    },
    { action: "deleteMeeting" },
  );
}
