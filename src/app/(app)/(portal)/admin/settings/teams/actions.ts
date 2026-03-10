"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { adminTeamMembers, adminTeams } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createTeam(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const responsibilities = (formData.get("responsibilities") as string) || null;
      const year = Number(formData.get("year"));

      await db.insert(adminTeams).values({
        name,
        description,
        responsibilities,
        year,
        orgId,
      });

      invalidate.settingsTeams();
    },
    { action: "createTeam" },
  );
}

export async function updateTeam(teamId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const responsibilities = (formData.get("responsibilities") as string) || null;

      await db.update(adminTeams).set({ name, description, responsibilities }).where(eq(adminTeams.id, teamId));

      invalidate.settingsTeams();
    },
    { action: "updateTeam" },
  );
}

export async function deleteTeam(teamId: string) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      await db.delete(adminTeams).where(eq(adminTeams.id, teamId));

      invalidate.settingsTeams();
    },
    { action: "deleteTeam" },
  );
}

export async function addTeamMember(teamId: string, userId: string, role: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db.insert(adminTeamMembers).values({
        teamId,
        userId,
        role: role || "member",
        orgId,
      });

      invalidate.settingsTeams();
    },
    { action: "addTeamMember" },
  );
}

export async function removeTeamMember(memberId: string) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      await db.delete(adminTeamMembers).where(eq(adminTeamMembers.id, memberId));

      invalidate.settingsTeams();
    },
    { action: "removeTeamMember" },
  );
}

export async function updateTeamMemberRole(memberId: string, role: string) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      await db.update(adminTeamMembers).set({ role }).where(eq(adminTeamMembers.id, memberId));

      invalidate.settingsTeams();
    },
    { action: "updateTeamMemberRole" },
  );
}
