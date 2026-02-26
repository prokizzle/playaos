"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

// Team actions
export async function createTeam(formData: FormData) {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const color = formData.get("color") as string;
  const mascot = formData.get("mascot") as string;

  const { error } = await supabase.from("waffolympics_teams").insert({
    year: new Date().getFullYear(),
    name,
    color: color || null,
    mascot: mascot || null,
  });

  if (error) {
    logError(error, { action: "createTeam" });
    return;
  }

  invalidate.adminWaffolympics();
}

export async function deleteTeam(teamId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("waffolympics_teams").update({ is_active: false }).eq("id", teamId);

  if (error) {
    logError(error, { action: "deleteTeam" });
    return;
  }

  invalidate.adminWaffolympics();
}

export async function addTeamMember(teamId: string, userId: string, role = "participant") {
  const supabase = await createClient();

  const { error } = await supabase.from("waffolympics_team_members").insert({
    team_id: teamId,
    user_id: userId,
    role,
  });

  if (error) {
    logError(error, { action: "addTeamMember" });
    return;
  }

  invalidate.adminWaffolympics();
}

export async function removeTeamMember(memberId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("waffolympics_team_members").delete().eq("id", memberId);

  if (error) {
    logError(error, { action: "removeTeamMember" });
    return;
  }

  invalidate.adminWaffolympics();
}

// Event actions
export async function createEvent(formData: FormData) {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const scoringType = formData.get("scoring_type") as string;
  const maxScore = parseInt(formData.get("max_score") as string, 10);
  const scheduledTime = formData.get("scheduled_time") as string;
  const location = formData.get("location") as string;

  const { error } = await supabase.from("waffolympics_events").insert({
    year: new Date().getFullYear(),
    name,
    description: description || null,
    scoring_type: scoringType || "points",
    max_score: Number.isNaN(maxScore) ? null : maxScore,
    scheduled_time: scheduledTime || null,
    location: location || null,
  });

  if (error) {
    logError(error, { action: "createEvent" });
    return;
  }

  invalidate.adminWaffolympics();
}

export async function deleteEvent(eventId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("waffolympics_events").update({ is_active: false }).eq("id", eventId);

  if (error) {
    logError(error, { action: "deleteEvent" });
    return;
  }

  invalidate.adminWaffolympics();
}

// Medal actions
export async function updateMedals(medalType: string, formData: FormData) {
  const supabase = await createClient();

  const quantityOrdered = parseInt(formData.get("quantity_ordered") as string, 10);
  const notes = formData.get("notes") as string;

  const { error } = await supabase.from("waffolympics_medals").upsert(
    {
      year: new Date().getFullYear(),
      medal_type: medalType,
      quantity_ordered: Number.isNaN(quantityOrdered) ? 0 : quantityOrdered,
      notes: notes || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "year,medal_type" },
  );

  if (error) {
    logError(error, { action: "updateMedals" });
    return;
  }

  invalidate.adminWaffolympics();
}

// Role actions
export async function assignRole(formData: FormData) {
  const supabase = await createClient();

  const eventId = formData.get("event_id") as string;
  const roleType = formData.get("role_type") as string;
  const userId = formData.get("user_id") as string;
  const notes = formData.get("notes") as string;

  const { error } = await supabase.from("waffolympics_roles").insert({
    event_id: eventId || null,
    role_type: roleType,
    user_id: userId || null,
    notes: notes || null,
  });

  if (error) {
    logError(error, { action: "assignRole" });
    return;
  }

  invalidate.adminWaffolympics();
}

export async function removeRole(roleId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("waffolympics_roles").delete().eq("id", roleId);

  if (error) {
    logError(error, { action: "removeRole" });
    return;
  }

  invalidate.adminWaffolympics();
}
