"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ActionError, AuthError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import type { MeetingCreateInput } from "@/lib/playaos/domains/meetings";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

export async function createMeeting(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      const title = formData.get("title") as string;
      let dateOptions: MeetingCreateInput["dateOptions"];
      try {
        dateOptions = JSON.parse((formData.get("date_options") as string) || "[]");
      } catch {
        throw new ActionError("Invalid date_options JSON", "VALIDATION");
      }
      const meetingId = await domains.meetings.create(
        {
          title,
          description: (formData.get("description") as string) || null,
          isMandatory: formData.get("is_mandatory") === "on",
          targetGroup: ((formData.get("target_group") as string) || "all_members") as MeetingCreateInput["targetGroup"],
          dateOptions,
        },
        member.id,
      );
      invalidate.adminMeetings();
      invalidate.memberMeetings();
      track(member.id, EVENTS.MEETING_CREATED, { meetingId, title });
    },
    { action: "createMeeting" },
  );
}

export async function deleteMeeting(meetingId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { meetings } = await requirePlayaosAdmin();
      await meetings.archive(meetingId);
      invalidate.adminMeetings();
      invalidate.memberMeetings();
    },
    { action: "deleteMeeting" },
  );
}
