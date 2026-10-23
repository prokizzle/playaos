import type {
  PlayaOSClient,
  SchedulingAdminOperation,
  SchedulingAdminResult,
  SchedulingAdminSettings,
} from "@playaos/api-client";

import type { Result } from "@/lib/errors/result";

import { type PlayaosBackend, resolveBackend } from "../flag";
export interface SchedulingDomain {
  booking(id: string): ReturnType<PlayaOSClient["scheduling"]["booking"]>;
  settings(): Promise<SchedulingAdminSettings>;
  operation(input: SchedulingAdminOperation): Promise<SchedulingAdminResult>;
}
function unwrap<T>(result: Result<T>): T {
  if (!result.success) throw new Error(result.error);
  return result.data;
}
export function buildSchedulingDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("scheduling"),
): SchedulingDomain {
  if (backend === "playaos")
    return {
      booking: (id) => getClient().scheduling.booking(id),
      settings: () => getClient().scheduling.adminSettings(),
      operation: (input) => getClient().scheduling.adminOperation(input),
    };
  return {
    booking: async () => {
      throw new Error("Use the legacy booking route on the legacy backend");
    },
    settings: async () => (await import("./scheduling-legacy-reads")).getLegacySchedulingSettings(),
    async operation(operation) {
      const legacy = await import("./scheduling-legacy-writes");
      switch (operation.action) {
        case "feed_settings":
          return unwrap(await legacy.getOrCreateCalendarFeedSettings());
        case "rotate_feed":
          return unwrap(await legacy.regenerateCalendarFeedToken());
        case "set_type": {
          const row = unwrap(await legacy.updateSchedulingType(operation.schedulingType, operation.externalUrl));
          return { interviewerId: row.id };
        }
        case "delete_availability":
          unwrap(await legacy.deleteAvailability(operation.id));
          return { success: true };
        case "delete_override":
          unwrap(await legacy.deleteOverride(operation.id));
          return { success: true };
        case "add_availability": {
          const input = operation.input;
          const row = unwrap(
            await legacy.updateAvailability(operation.interviewerId, {
              day_of_week: input.dayOfWeek,
              start_time: input.startTime,
              end_time: input.endTime,
              timezone: input.timezone,
            }),
          );
          return {
            availability: {
              id: row.id,
              dayOfWeek: row.day_of_week,
              startTime: row.start_time,
              endTime: row.end_time,
              timezone: row.timezone,
            },
          };
        }
        case "add_override": {
          const input = operation.input;
          const row = unwrap(
            await legacy.addOverride(operation.interviewerId, {
              override_date: input.overrideDate,
              override_type: input.overrideType,
              start_time: input.startTime,
              end_time: input.endTime,
            }),
          );
          return {
            override: {
              id: row.id,
              overrideDate: row.override_date,
              overrideType: row.override_type,
              startTime: row.start_time,
              endTime: row.end_time,
              reason: row.reason,
            },
          };
        }
      }
    },
  };
}
