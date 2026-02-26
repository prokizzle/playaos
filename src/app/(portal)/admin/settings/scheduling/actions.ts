"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { logError, logInfo } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

interface AvailabilityInput {
  day_of_week: number;
  start_time: string;
  end_time: string;
  timezone: string;
}

interface OverrideInput {
  override_date: string;
  override_type: "block" | "available";
  start_time: string | null;
  end_time: string | null;
}

export async function updateAvailability(interviewerId: string, input: AvailabilityInput) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify interviewer belongs to user
      const { data: interviewer } = await supabase
        .from("interviewers")
        .select("id, user_id")
        .eq("id", interviewerId)
        .single();

      if (!interviewer || interviewer.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const { data, error } = await supabase
        .from("interviewer_availability")
        .insert({
          interviewer_id: interviewerId,
          ...input,
        })
        .select()
        .single();

      if (error) throw error;

      invalidate.settingsScheduling();
      return data;
    },
    { action: "updateAvailability" },
  );
}

export async function deleteAvailability(availabilityId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify ownership via join
      const { data: availability } = await supabase
        .from("interviewer_availability")
        .select("id, interviewer_id")
        .eq("id", availabilityId)
        .single();

      if (!availability) {
        throw new Error("Availability not found");
      }

      // Check interviewer ownership
      const { data: interviewer } = await supabase
        .from("interviewers")
        .select("user_id")
        .eq("id", availability.interviewer_id)
        .single();

      if (!interviewer || interviewer.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const result = await supabase.from("interviewer_availability").delete().eq("id", availabilityId);

      unwrapMutation(result);

      invalidate.settingsScheduling();
    },
    { action: "deleteAvailability" },
  );
}

export async function addOverride(interviewerId: string, input: OverrideInput) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify interviewer belongs to user
      const { data: interviewer } = await supabase
        .from("interviewers")
        .select("id, user_id")
        .eq("id", interviewerId)
        .single();

      if (!interviewer || interviewer.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const { data, error } = await supabase
        .from("availability_overrides")
        .insert({
          interviewer_id: interviewerId,
          ...input,
        })
        .select()
        .single();

      if (error) throw error;

      invalidate.settingsScheduling();
      return data;
    },
    { action: "addOverride" },
  );
}

export async function deleteOverride(overrideId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify ownership via join
      const { data: override } = await supabase
        .from("availability_overrides")
        .select("id, interviewer_id")
        .eq("id", overrideId)
        .single();

      if (!override) {
        throw new Error("Override not found");
      }

      // Check interviewer ownership
      const { data: interviewer } = await supabase
        .from("interviewers")
        .select("user_id")
        .eq("id", override.interviewer_id)
        .single();

      if (!interviewer || interviewer.user_id !== user.id) {
        throw new Error("Unauthorized");
      }

      const result = await supabase.from("availability_overrides").delete().eq("id", overrideId);

      unwrapMutation(result);

      invalidate.settingsScheduling();
    },
    { action: "deleteOverride" },
  );
}

export async function updateSchedulingType(schedulingType: "google" | "external" | "manual", externalUrl?: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Validate external URL if provided
      if (schedulingType === "external" && externalUrl) {
        try {
          new URL(externalUrl);
        } catch {
          throw new Error("Invalid URL format");
        }
      }

      // Upsert interviewer record
      const { data, error } = await supabase
        .from("interviewers")
        .upsert(
          {
            user_id: user.id,
            scheduling_type: schedulingType,
            external_scheduling_url: schedulingType === "external" ? (externalUrl ?? null) : null,
            is_active: true,
          },
          { onConflict: "user_id" },
        )
        .select()
        .single();

      if (error) {
        logError(error, {
          action: "updateSchedulingType",
          userId: user.id,
          extra: {
            schedulingType,
            errorCode: error.code,
            errorDetails: error.details,
          },
        });
        throw error;
      }

      logInfo("updateSchedulingType success", { userId: user.id, extra: { schedulingType } });
      invalidate.settingsScheduling();
      return data;
    },
    { action: "updateSchedulingType" },
  );
}
