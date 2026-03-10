"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { meetingDateOptions, meetings } from "@/lib/drizzle/schema/schema";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createMeeting(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      const title = formData.get("title") as string;
      const description = formData.get("description") as string;
      const isMandatory = formData.get("is_mandatory") === "on";
      const targetGroup = (formData.get("target_group") as string) || "all_members";
      const dateOptionsJson = formData.get("date_options") as string;

      // Insert the meeting
      const [meeting] = await db
        .insert(meetings)
        .values({
          title,
          description: description || null,
          isMandatory,
          targetGroup,
          createdBy: profileId,
          year: new Date().getFullYear(),
          orgId,
        })
        .returning({ id: meetings.id });

      if (!meeting) {
        throw new Error("Failed to create meeting");
      }

      // Insert date options
      let dateOptions: Array<{ starts_at: string; ends_at?: string; location?: string }> = [];
      try {
        dateOptions = JSON.parse(dateOptionsJson || "[]");
      } catch {
        throw new ValidationError("Invalid date_options JSON");
      }

      if (dateOptions.length > 0) {
        await db.insert(meetingDateOptions).values(
          dateOptions.map((opt) => ({
            meetingId: meeting.id,
            startsAt: opt.starts_at,
            endsAt: opt.ends_at || null,
            location: opt.location || null,
            orgId,
          })),
        );
      }

      // Meeting invitations / broadcasts are handled by a third-party service.

      invalidate.adminMeetings();
      invalidate.memberMeetings();
      track(profileId, EVENTS.MEETING_CREATED, { meetingId: meeting.id, title });
    },
    { action: "createMeeting" },
  );
}

export async function deleteMeeting(meetingId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(meetings)
        .set({ isActive: false })
        .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)));

      invalidate.adminMeetings();
      invalidate.memberMeetings();
    },
    { action: "deleteMeeting" },
  );
}
