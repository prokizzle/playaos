"use server";

import { invalidate } from "@/lib/cache";
import { ActionError, ConflictError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrap, unwrapMutation } from "@/lib/errors/helpers";
import { logError, logInfo } from "@/lib/errors/logger";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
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

async function requireAdminContext() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);

  if (!isAdmin) {
    throw new ForbiddenError("You must be an admin to manage interview scheduling.");
  }

  return { user, supabase };
}

async function getOrCreateCalendarFeedToken(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<string> {
  const profile = unwrap<{ calendar_feed_token: string | null }>(
    await supabase.from("profiles").select("calendar_feed_token").eq("id", userId).single(),
    "Profile",
  );

  if (profile.calendar_feed_token) {
    return profile.calendar_feed_token;
  }

  const generatedToken = crypto.randomUUID();
  const { data: updatedProfile, error: updateError } = await supabase
    .from("profiles")
    .update({ calendar_feed_token: generatedToken })
    .eq("id", userId)
    .is("calendar_feed_token", null)
    .select("calendar_feed_token")
    .maybeSingle();

  if (updateError) {
    throw new ActionError(updateError.message, "DATABASE");
  }

  if (updatedProfile?.calendar_feed_token) {
    return updatedProfile.calendar_feed_token;
  }

  const refreshedProfile = unwrap<{ calendar_feed_token: string | null }>(
    await supabase.from("profiles").select("calendar_feed_token").eq("id", userId).single(),
    "Profile",
  );

  if (!refreshedProfile.calendar_feed_token) {
    throw new ConflictError("Failed to create calendar feed token.");
  }

  return refreshedProfile.calendar_feed_token;
}

async function getOrCreateInterviewerId(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<string> {
  const { data: existingInterviewer, error: existingError } = await supabase
    .from("interviewers")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (existingError) {
    throw new ActionError(existingError.message, "DATABASE");
  }

  if (existingInterviewer) {
    return existingInterviewer.id;
  }

  const interviewer = unwrap<{ id: string }>(
    await supabase.from("interviewers").insert({ user_id: userId, is_active: false }).select("id").single(),
    "Interviewer",
  );

  return interviewer.id;
}

export async function getOrCreateCalendarFeedSettings() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy scheduling writes");
      const { user, supabase } = await requireAdminContext();
      const token = await getOrCreateCalendarFeedToken(supabase, user.id);
      const interviewerId = await getOrCreateInterviewerId(supabase, user.id);

      return { token, interviewerId };
    },
    { action: "getOrCreateCalendarFeedSettings" },
  );
}

export async function regenerateCalendarFeedToken() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy scheduling writes");
      const { user, supabase } = await requireAdminContext();
      const token = crypto.randomUUID();

      unwrap(
        await supabase
          .from("profiles")
          .update({ calendar_feed_token: token })
          .eq("id", user.id)
          .select("calendar_feed_token")
          .single(),
        "Profile",
      );

      invalidate.settingsScheduling();
      return { token };
    },
    { action: "regenerateCalendarFeedToken" },
  );
}

export async function updateAvailability(interviewerId: string, input: AvailabilityInput) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy scheduling writes");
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
      assertLegacyBackend("Legacy scheduling writes");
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
      assertLegacyBackend("Legacy scheduling writes");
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
      assertLegacyBackend("Legacy scheduling writes");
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
      assertLegacyBackend("Legacy scheduling writes");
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
