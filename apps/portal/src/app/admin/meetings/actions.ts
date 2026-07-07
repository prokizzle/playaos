"use server";

import { dbAdmin } from "@playa-os/db/client";
import { meetingDateOptions, meetings } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const TARGET_GROUP_VALUES = ["all_members", "admins", "virgin_burners"] as const;

// HTML datetime-local values look like 2026-05-22T14:30. Validate the
// shape + that Date.parse succeeds; reject NaN. Z's `.datetime()` requires
// full ISO with timezone, which the browser input does not produce.
const datetimeLocalRefine = (val: string | null | undefined) => {
  if (val == null || val === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(val)) return false;
  return !Number.isNaN(Date.parse(val));
};

const dateOptionSchema = z
  .object({
    starts_at: z
      .string()
      .min(1, "starts_at is required")
      .refine((v) => datetimeLocalRefine(v), { message: "starts_at must be a valid datetime-local value" }),
    ends_at: z
      .string()
      .optional()
      .nullable()
      .refine((v) => datetimeLocalRefine(v ?? ""), { message: "ends_at must be a valid datetime-local value" }),
    location: z.string().optional().nullable(),
  })
  .refine((d) => !d.ends_at || Date.parse(d.ends_at) > Date.parse(d.starts_at), {
    message: "ends_at must be after starts_at",
    path: ["ends_at"],
  });

const createMeetingSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  description: z.string().trim().optional().nullable(),
  is_mandatory: z.boolean(),
  target_group: z.enum(TARGET_GROUP_VALUES),
  date_options: z.array(dateOptionSchema),
});

export async function createMeeting(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      // V3: derive year from camp's active year, not server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        throw new ConflictError("No active camp year — set one in Bookkeeping before scheduling meetings");
      }

      const dateOptionsJson = (formData.get("date_options") as string | null) ?? "[]";
      let dateOptionsRaw: unknown;
      try {
        dateOptionsRaw = JSON.parse(dateOptionsJson);
      } catch {
        throw new ValidationError("Invalid date_options JSON");
      }

      const parsed = createMeetingSchema.safeParse({
        title: formData.get("title"),
        description: formData.get("description"),
        is_mandatory: formData.get("is_mandatory") === "on",
        target_group: (formData.get("target_group") as string | null) ?? "all_members",
        date_options: dateOptionsRaw,
      });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }

      const meetingId = await dbAdmin.transaction(async (tx) => {
        const [meeting] = await tx
          .insert(meetings)
          .values({
            title: parsed.data.title,
            description: parsed.data.description || null,
            isMandatory: parsed.data.is_mandatory,
            targetGroup: parsed.data.target_group,
            createdBy: profileId,
            year: activeYear.year,
            orgId,
          })
          .returning({ id: meetings.id });

        if (!meeting) {
          throw new Error("Failed to create meeting");
        }

        if (parsed.data.date_options.length > 0) {
          await tx.insert(meetingDateOptions).values(
            parsed.data.date_options.map((opt) => ({
              meetingId: meeting.id,
              startsAt: opt.starts_at,
              endsAt: opt.ends_at || null,
              location: opt.location || null,
              orgId,
            })),
          );
        }

        return meeting.id;
      });

      invalidate.adminMeetings();
      invalidate.memberMeetings();
      track(profileId, EVENTS.MEETING_CREATED, { meetingId, title: parsed.data.title }).catch(() => undefined);
    },
    { action: "createMeeting" },
  );
}

export async function deleteMeeting(meetingId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const updated = await dbAdmin
        .update(meetings)
        .set({ isActive: false })
        .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
        .returning({ id: meetings.id });

      if (updated.length === 0) {
        throw new NotFoundError("Meeting");
      }

      invalidate.adminMeetings();
      invalidate.memberMeetings();
    },
    { action: "deleteMeeting" },
  );
}
