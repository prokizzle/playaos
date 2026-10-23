"use server";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
export async function getOrCreateCalendarFeedSettings() {
  return withErrorHandling(
    async () => {
      const result = await (await requirePlayaosAdmin()).scheduling.operation({ action: "feed_settings" });
      if (!result.token || !result.interviewerId) throw new Error("Calendar feed settings unavailable");
      return { token: result.token, interviewerId: result.interviewerId };
    },
    { action: "getOrCreateCalendarFeedSettings" },
  );
}
export async function regenerateCalendarFeedToken() {
  return withErrorHandling(
    async () => {
      const result = await (await requirePlayaosAdmin()).scheduling.operation({ action: "rotate_feed" });
      if (!result.token) throw new Error("Calendar feed token unavailable");
      invalidate.settingsScheduling();
      return { token: result.token };
    },
    { action: "regenerateCalendarFeedToken" },
  );
}
export async function updateSchedulingType(schedulingType: "google" | "external" | "manual", externalUrl?: string) {
  return withErrorHandling(
    async () => {
      const result = await (await requirePlayaosAdmin()).scheduling.operation({
        action: "set_type",
        schedulingType,
        externalUrl,
      });
      invalidate.settingsScheduling();
      return result;
    },
    { action: "updateSchedulingType" },
  );
}
export async function updateAvailability(
  interviewerId: string,
  input: { day_of_week: number; start_time: string; end_time: string; timezone: string },
) {
  return withErrorHandling(
    async () => {
      const result = await (await requirePlayaosAdmin()).scheduling.operation({
        action: "add_availability",
        interviewerId,
        input: {
          dayOfWeek: input.day_of_week,
          startTime: input.start_time,
          endTime: input.end_time,
          timezone: input.timezone,
        },
      });
      const row = result.availability;
      if (!row) throw new Error("Availability unavailable");
      invalidate.settingsScheduling();
      return {
        id: row.id,
        day_of_week: row.dayOfWeek,
        start_time: row.startTime,
        end_time: row.endTime,
        timezone: row.timezone,
      };
    },
    { action: "updateAvailability" },
  );
}
export async function deleteAvailability(id: string) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).scheduling.operation({ action: "delete_availability", id });
      invalidate.settingsScheduling();
    },
    { action: "deleteAvailability" },
  );
}
export async function addOverride(
  interviewerId: string,
  input: {
    override_date: string;
    override_type: "block" | "available";
    start_time: string | null;
    end_time: string | null;
  },
) {
  return withErrorHandling(
    async () => {
      const result = await (await requirePlayaosAdmin()).scheduling.operation({
        action: "add_override",
        interviewerId,
        input: {
          overrideDate: input.override_date,
          overrideType: input.override_type,
          startTime: input.start_time,
          endTime: input.end_time,
        },
      });
      const row = result.override;
      if (!row) throw new Error("Override unavailable");
      invalidate.settingsScheduling();
      return {
        id: row.id,
        override_date: row.overrideDate,
        override_type: row.overrideType,
        start_time: row.startTime,
        end_time: row.endTime,
        reason: row.reason,
      };
    },
    { action: "addOverride" },
  );
}
export async function deleteOverride(id: string) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).scheduling.operation({ action: "delete_override", id });
      invalidate.settingsScheduling();
    },
    { action: "deleteOverride" },
  );
}
