"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

export async function createTeam(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const responsibilities = (formData.get("responsibilities") as string) || null;
      const year = Number(formData.get("year"));

      const { error } = await supabase.from("admin_teams").insert({
        name,
        description,
        responsibilities,
        year,
      });

      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "createTeam" },
  );
}

export async function updateTeam(teamId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const responsibilities = (formData.get("responsibilities") as string) || null;

      const { error } = await supabase
        .from("admin_teams")
        .update({ name, description, responsibilities })
        .eq("id", teamId);

      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "updateTeam" },
  );
}

export async function deleteTeam(teamId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { error } = await supabase.from("admin_teams").delete().eq("id", teamId);

      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "deleteTeam" },
  );
}

export async function addTeamMember(teamId: string, userId: string, role: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { error } = await supabase.from("admin_team_members").insert({
        team_id: teamId,
        user_id: userId,
        role: role || "member",
      });

      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "addTeamMember" },
  );
}

export async function removeTeamMember(memberId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { error } = await supabase.from("admin_team_members").delete().eq("id", memberId);

      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "removeTeamMember" },
  );
}

export async function updateTeamMemberRole(memberId: string, role: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { error } = await supabase.from("admin_team_members").update({ role }).eq("id", memberId);

      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "updateTeamMemberRole" },
  );
}
