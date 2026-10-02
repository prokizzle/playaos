"use server";

import { dbAdmin } from "@playa-os/db/client";
import { adminTeamMembers, adminTeams, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

// `dbAdmin` bypasses RLS, so every mutation must carry an explicit `orgId`
// predicate — otherwise a portal admin could mutate another camp's row by id
// (PLA-211). The `*_id` columns are single-column FKs with no composite org
// key, so referencing rows are checked against the session org too.

export async function createTeam(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const responsibilities = (formData.get("responsibilities") as string) || null;
      const year = Number(formData.get("year"));

      await dbAdmin.insert(adminTeams).values({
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
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const responsibilities = (formData.get("responsibilities") as string) || null;

      await dbAdmin
        .update(adminTeams)
        .set({ name, description, responsibilities })
        .where(and(eq(adminTeams.id, teamId), eq(adminTeams.orgId, orgId)));

      invalidate.settingsTeams();
    },
    { action: "updateTeam" },
  );
}

export async function deleteTeam(teamId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin.delete(adminTeams).where(and(eq(adminTeams.id, teamId), eq(adminTeams.orgId, orgId)));

      invalidate.settingsTeams();
    },
    { action: "deleteTeam" },
  );
}

export async function addTeamMember(teamId: string, userId: string, role: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // The team_id / user_id FKs are single-column (no `(id, org_id)` composite),
      // so an unchecked insert could attach another camp's team or profile to
      // this org's membership row. Verify both referenced rows belong to the
      // session org before inserting.
      const team = await dbAdmin.query.adminTeams.findFirst({
        where: and(eq(adminTeams.id, teamId), eq(adminTeams.orgId, orgId)),
        columns: { id: true },
      });
      if (!team) throw new NotFoundError("Team", teamId);

      const member = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (!member) throw new NotFoundError("Member", userId);

      await dbAdmin.insert(adminTeamMembers).values({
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
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .delete(adminTeamMembers)
        .where(and(eq(adminTeamMembers.id, memberId), eq(adminTeamMembers.orgId, orgId)));

      invalidate.settingsTeams();
    },
    { action: "removeTeamMember" },
  );
}

export async function updateTeamMemberRole(memberId: string, role: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .update(adminTeamMembers)
        .set({ role })
        .where(and(eq(adminTeamMembers.id, memberId), eq(adminTeamMembers.orgId, orgId)));

      invalidate.settingsTeams();
    },
    { action: "updateTeamMemberRole" },
  );
}
