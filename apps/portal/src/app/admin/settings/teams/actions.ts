"use server";

import { dbAdmin } from "@playa-os/db/client";
import { adminTeamMembers, adminTeams, profiles } from "@playa-os/db/schema";
import { requireFullAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray } from "drizzle-orm";

import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { teamScopeCondition } from "./teams-scope";

// `dbAdmin` bypasses RLS, so every mutation must carry an explicit `orgId`
// predicate — otherwise a portal admin could mutate another camp's row by id
// (PLA-211). The `*_id` columns are single-column FKs with no composite org
// key, so referencing rows are checked against the session org too.
//
// ADR-132: every action takes the scope token the page rendered and re-authorizes it, so a team
// or membership id only resolves inside that event (or annual year), never another one.
//
// Admin teams grant admin privilege, so only full admins (role admin|super_admin) manage them,
// matching the page, which sends delegated admins back to the member portal. Delegates are
// refused by the full-admin gate and the scope resolver gets the caller's raw actor.

interface AdminActor {
  orgId: string;
  profileId: string;
  role: string | null;
}

/** Re-authorize the rendered scope token for a caller the full-admin gate already admitted. */
async function resolveWritableScope(ctx: AdminActor, scopeToken: unknown): Promise<RenderableEventScope> {
  const { orgId, profileId, role } = ctx;
  // Raw actor on purpose: every caller passed the full-admin gate, so no delegate elevation applies.
  // Default write access: an archived event throws EventReadOnlyError (ADR-132).
  return resolveRenderedEventScope({ orgId, profileId, role }, scopeToken, "manage");
}

/**
 * The membership row by id, pinned to the session org and to a team of the session org inside the
 * rendered scope. Used as the WHERE of the membership write itself, so the scope check and the
 * write are one statement (no check-then-write window).
 */
function scopedMembershipCondition(orgId: string, scope: RenderableEventScope, memberId: string) {
  return and(
    eq(adminTeamMembers.id, memberId),
    eq(adminTeamMembers.orgId, orgId),
    inArray(
      adminTeamMembers.teamId,
      dbAdmin
        .select({ id: adminTeams.id })
        .from(adminTeams)
        .where(and(eq(adminTeams.orgId, orgId), teamScopeCondition(orgId, scope))),
    ),
  );
}

function teamFields(formData: FormData) {
  return {
    name: formData.get("name") as string,
    description: (formData.get("description") as string) || null,
    responsibilities: (formData.get("responsibilities") as string) || null,
  };
}

export async function createTeam(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const scope = await resolveWritableScope(ctx, scopeToken);

      // The year is the scope's, never a form field: a forged `year` cannot file a team elsewhere.
      await dbAdmin.insert(adminTeams).values({
        ...teamFields(formData),
        eventId: scope.kind === "event" ? scope.event.id : null,
        year: scope.year,
        orgId: ctx.orgId,
      });

      invalidate.settingsTeams();
    },
    { action: "createTeam" },
  );
}

export async function updateTeam(scopeToken: unknown, teamId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const scope = await resolveWritableScope(ctx, scopeToken);

      const updated = await dbAdmin
        .update(adminTeams)
        .set(teamFields(formData))
        .where(and(eq(adminTeams.id, teamId), eq(adminTeams.orgId, ctx.orgId), teamScopeCondition(ctx.orgId, scope)))
        .returning({ id: adminTeams.id });
      if (updated.length === 0) throw new NotFoundError("Team", teamId);

      invalidate.settingsTeams();
    },
    { action: "updateTeam" },
  );
}

export async function deleteTeam(scopeToken: unknown, teamId: string) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const scope = await resolveWritableScope(ctx, scopeToken);

      const deleted = await dbAdmin
        .delete(adminTeams)
        .where(and(eq(adminTeams.id, teamId), eq(adminTeams.orgId, ctx.orgId), teamScopeCondition(ctx.orgId, scope)))
        .returning({ id: adminTeams.id });
      if (deleted.length === 0) throw new NotFoundError("Team", teamId);

      invalidate.settingsTeams();
    },
    { action: "deleteTeam" },
  );
}

export async function addTeamMember(scopeToken: unknown, teamId: string, userId: string, role: string) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const scope = await resolveWritableScope(ctx, scopeToken);
      const { orgId } = ctx;

      // The team_id / user_id FKs are single-column (no `(id, org_id)` composite),
      // so an unchecked insert could attach another camp's team or profile to
      // this org's membership row. Verify both referenced rows belong to the
      // session org (and the team to the rendered scope) before inserting.
      const [team] = await dbAdmin
        .select({ id: adminTeams.id })
        .from(adminTeams)
        .where(and(eq(adminTeams.id, teamId), eq(adminTeams.orgId, orgId), teamScopeCondition(orgId, scope)))
        .limit(1);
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

export async function removeTeamMember(scopeToken: unknown, memberId: string) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const scope = await resolveWritableScope(ctx, scopeToken);

      const deleted = await dbAdmin
        .delete(adminTeamMembers)
        .where(scopedMembershipCondition(ctx.orgId, scope, memberId))
        .returning({ id: adminTeamMembers.id });
      if (deleted.length === 0) throw new NotFoundError("Team member", memberId);

      invalidate.settingsTeams();
    },
    { action: "removeTeamMember" },
  );
}

export async function updateTeamMemberRole(scopeToken: unknown, memberId: string, role: string) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFullAdminContext();
      const scope = await resolveWritableScope(ctx, scopeToken);

      const updated = await dbAdmin
        .update(adminTeamMembers)
        .set({ role })
        .where(scopedMembershipCondition(ctx.orgId, scope, memberId))
        .returning({ id: adminTeamMembers.id });
      if (updated.length === 0) throw new NotFoundError("Team member", memberId);

      invalidate.settingsTeams();
    },
    { action: "updateTeamMemberRole" },
  );
}
