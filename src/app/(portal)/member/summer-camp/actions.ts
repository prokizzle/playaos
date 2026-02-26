"use server";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function submitRSVP(userId: string, eventId: string, formData: FormData) {
  const supabase = await createClient();

  const nightsAttending = JSON.parse(formData.get("nights_attending") as string) as string[];
  const isDayTripOnly = formData.get("is_day_trip_only") === "true";
  const dietaryRestrictions = formData.get("dietary_restrictions") as string;
  const notes = formData.get("notes") as string;

  const data = {
    user_id: userId,
    event_id: eventId,
    status: "confirmed",
    nights_attending: nightsAttending,
    is_day_trip_only: isDayTripOnly,
    dietary_restrictions: dietaryRestrictions || null,
    notes: notes || null,
    owes_food: true,
    updated_at: new Date().toISOString(),
  } as Record<string, unknown>;

  // Check if RSVP exists
  const { data: existing } = await supabase
    .from("summer_camp_rsvps")
    .select("id")
    .eq("user_id", userId)
    .eq("event_id", eventId)
    .single();

  let error: { message: string } | null = null;
  if (existing) {
    const result = await supabase
      .from("summer_camp_rsvps")
      .update(data as never)
      .eq("id", existing.id);
    error = result.error;
  } else {
    const result = await supabase.from("summer_camp_rsvps").insert(data as never);
    error = result.error;
  }

  if (error) {
    logError(error, { action: "submitRSVP" });
    return { error: error.message };
  }

  invalidate.memberSummerCamp();
  identifyFromDb(userId);
  track(userId, EVENTS.SUMMER_CAMP_RSVP_SUBMITTED, { eventId });
  return { success: true };
}

export async function cancelRSVP(rsvpId: string) {
  const supabase = await createClient();

  // Fetch user_id before updating so we can sync contact properties
  const { data: rsvp, error: fetchError } = await supabase
    .from("summer_camp_rsvps")
    .select("user_id")
    .eq("id", rsvpId)
    .single();

  if (fetchError || !rsvp) {
    return { error: "RSVP not found" };
  }

  const { error } = await supabase
    .from("summer_camp_rsvps")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", rsvpId);

  if (error) {
    logError(error, { action: "cancelRSVP" });
    return { error: error.message };
  }

  invalidate.memberSummerCamp();
  identifyFromDb(rsvp.user_id);
  return { success: true };
}

export async function signUpForTask(userId: string, taskId: string) {
  const supabase = await createClient();

  // Check if task is full
  const { data: task } = await supabase
    .from("summer_camp_tasks")
    .select(`
      max_signups,
      signups:summer_camp_task_signups(count)
    `)
    .eq("id", taskId)
    .single();

  if (task?.max_signups) {
    const signupCount = task.signups?.[0]?.count ?? 0;
    if (signupCount >= task.max_signups) {
      return { error: "This task is full" };
    }
  }

  const { error } = await supabase.from("summer_camp_task_signups").insert({
    task_id: taskId,
    user_id: userId,
  });

  if (error) {
    logError(error, { action: "signUpForTask" });
    return { error: error.message };
  }

  invalidate.memberSummerCamp();
  track(userId, EVENTS.SUMMER_CAMP_TASK_SIGNUP, { taskId });
  return { success: true };
}

export async function cancelTaskSignup(userId: string, taskId: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from("summer_camp_task_signups")
    .delete()
    .eq("user_id", userId)
    .eq("task_id", taskId);

  if (error) {
    logError(error, { action: "cancelTaskSignup" });
    return { error: error.message };
  }

  invalidate.memberSummerCamp();
  track(userId, EVENTS.SUMMER_CAMP_TASK_CANCELLED, { taskId });
  return { success: true };
}
