import { type NextRequest, NextResponse } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel } from "@playa-os/db/queries";
import { profiles } from "@playa-os/db/schema";
import { normalizeAdminRoles } from "@playa-os/portal-auth/roles";
import { ContractError, isAdminRole } from "@playa-os/portal-data/contracts";
import { deleteOrgProfile } from "@playa-os/portal-data/members/delete-profile";
import { updateOrgProfileStatus } from "@playa-os/portal-data/members/update-profile-status";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { PlanLimitError } from "@playa-os/portal-infra/errors";
import { ConflictError, EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { apiEventScopeError, getRequestEventScope } from "@/lib/request-event-scope";
import { readScopeParticipation } from "@/lib/scope-participation";
import { getScopeTeamNamesByProfile } from "@/lib/scope-team-names";
import { writeScopeFields } from "@/lib/write-rendered-scope";

const VALID_ROLES = ["member", "admin", "super_admin"] as const;

const updateRoleSchema = z.object({
  action: z.literal("update_role"),
  role: z.enum(VALID_ROLES),
});

const updateStatusSchema = z.object({
  action: z.literal("update_status"),
  status: z.string().min(1),
});

const editProfileSchema = z.object({
  action: z.literal("edit_profile"),
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().optional().nullable(),
  playaName: z.string().optional().nullable(),
  bio: z.string().optional().nullable(),
});

const updateAdminRolesSchema = z.object({
  action: z.literal("update_admin_roles"),
  adminRoles: z.array(z.string()),
});

const setBikeInterestSchema = z.object({
  action: z.literal("set_bike_interest"),
  wantsBikeRental: z.boolean(),
  bikeTypePreference: z.enum(["ebike", "pedal"]).optional().nullable(),
});

const actionSchema = z.discriminatedUnion("action", [
  updateRoleSchema,
  updateStatusSchema,
  editProfileSchema,
  updateAdminRolesSchema,
  setBikeInterestSchema,
]);

/**
 * GET /api/admin/members/:id
 * Returns full member profile for admin view.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;
    // The request's event scope (ADR-132, playa-0i3qp.11.2.20): the participation fields and the
    // admin teams come from that event or annual year, never the server clock.
    const scope = await getRequestEventScope({ orgId, profileId: user.id, role: user.role }, "manage");
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);

    const [member, campYear, yearsAttended] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
      }),
      readScopeParticipation(orgId, scope, id),
      getYearsAttended(id, orgId),
    ]);

    if (!member) {
      return apiError("Member not found", 404);
    }

    // The scope's teams, not the year's: event B's teams must not title a member on event A's page.
    const teamNames = await getScopeTeamNamesByProfile(orgId, scope, [member.id]);

    return apiSuccess({
      id: member.id,
      name: member.name,
      firstName: member.firstName,
      lastName: member.lastName,
      email: member.email,
      phone: member.phone,
      role: member.role,
      status: member.status,
      adminRoles: member.adminRoles,
      adminTitle: formatAdminTeamLabel(teamNames.get(member.id)),
      playaName: member.playaName,
      bio: member.bio,
      profilePhotoUrl: member.profilePhotoPath,
      isAttendingThisYear: campYear?.attendanceResponse === "attending",
      // Travel (from member_camp_years)
      arrivalDate: campYear?.arrivalDate ?? null,
      departureDate: campYear?.departureDate ?? null,
      arrivalTime: campYear?.arrivalTime ?? null,
      departureTime: campYear?.departureTime ?? null,
      transportMode: campYear?.transportMode ?? null,
      isBuildWeek: campYear?.isBuildWeek ?? null,
      buildArrivalDate: campYear?.buildArrivalDate ?? null,
      isStrike: campYear?.isStrike ?? null,
      // Preferences (profile-level)
      dietaryRestrictions: member.dietaryRestrictions,
      otherAllergies: member.otherAllergies,
      hasEpipen: member.hasEpipen,
      // Preferences (from member_camp_years)
      wantsBikeRental: campYear?.wantsBikeRental ?? null,
      bikeTypePreference: campYear?.bikeTypePreference ?? null,
      tshirtSize: member.tshirtSize,
      cookOrCleanPreference: campYear?.cookOrCleanPreference ?? null,
      // Social
      socialMedia: member.socialMedia,
      showSocialsInDirectory: member.showSocialsInDirectory,
      directoryNameDisplay: member.directoryNameDisplay,
      // Emergency
      emergencyContactName: member.emergencyContactName,
      emergencyContactRelationship: member.emergencyContactRelationship,
      emergencyContactPhone: member.emergencyContactPhone,
      // Tickets (from member_camp_years)
      ticketStatus: campYear?.ticketStatus ?? null,
      ticketConfirmationNumber: campYear?.ticketConfirmationNumber ?? null,
      // Meta
      homeCity: member.homeCity,
      birthday: member.birthday,
      yearsAttended,
      teamInterests: member.teamInterests,
      invitedAt: member.invitedAt,
      createdAt: member.createdAt,
    });
  } catch (err) {
    logError(err, { action: "admin/members/[id]" });
    return apiError("Failed to fetch member", 500);
  }
}

/**
 * PATCH /api/admin/members/:id
 * Update member role, status, profile, or admin roles.
 * Body must include "action" discriminator.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;
    const body = await request.json();
    const validated = actionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    // Verify member exists (include privilege columns for grant/demote checks)
    const member = await dbAdmin.query.profiles.findFirst({
      columns: { id: true, role: true, status: true, isDeveloper: true },
      where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
    });
    if (!member) return apiError("Member not found", 404);

    const action = validated.data;

    switch (action.action) {
      case "update_role": {
        // Super admin required to grant or revoke admin-conferring roles (PLA-1057).
        const escalating = isAdminRole(action.role);
        const demoting = !escalating && (isAdminRole(member.role) || member.isDeveloper === true);
        if ((escalating || demoting) && user.role !== "super_admin") {
          return apiError(
            escalating
              ? "Only super admins can grant an admin role"
              : "Only super admins can remove another admin's access",
            403,
          );
        }

        await dbAdmin
          .update(profiles)
          .set({ role: action.role })
          .where(and(eq(profiles.id, id), eq(profiles.orgId, orgId)));

        return apiSuccess({ success: true, action: "update_role", role: action.role });
      }

      case "update_status": {
        // The same status validation, transition rules and plan caps as the admin server action
        // (PORTAL-03): one domain function behind both transports.
        try {
          await updateOrgProfileStatus(orgId, id, action.status);
        } catch (statusError) {
          if (statusError instanceof ContractError) return apiError(statusError.message, 400);
          if (statusError instanceof NotFoundError) return apiError("Member not found", 404);
          if (statusError instanceof PlanLimitError) return apiError(statusError.message, 402);
          throw statusError;
        }

        return apiSuccess({ success: true, action: "update_status", status: action.status });
      }

      case "edit_profile": {
        const updates: Partial<typeof profiles.$inferInsert> = {};
        if (action.firstName !== undefined) updates.firstName = action.firstName;
        if (action.lastName !== undefined) updates.lastName = action.lastName;
        if (action.phone !== undefined) updates.phone = action.phone;
        if (action.playaName !== undefined) updates.playaName = action.playaName;
        if (action.bio !== undefined) updates.bio = action.bio;

        if (Object.keys(updates).length === 0) {
          return apiError("No fields to update", 400);
        }

        await dbAdmin
          .update(profiles)
          .set(updates)
          .where(and(eq(profiles.id, id), eq(profiles.orgId, orgId)));

        return apiSuccess({ success: true, action: "edit_profile" });
      }

      case "update_admin_roles": {
        const adminRoles = normalizeAdminRoles(action.adminRoles);
        await dbAdmin
          .update(profiles)
          .set({ adminRoles })
          .where(and(eq(profiles.id, id), eq(profiles.orgId, orgId)));

        return apiSuccess({ success: true, action: "update_admin_roles", adminRoles });
      }

      case "set_bike_interest": {
        // A declined bike rental can't carry a type preference — normalize server-side so
        // this holds regardless of what a direct caller sends.
        const bikeTypePreference = action.wantsBikeRental ? (action.bikeTypePreference ?? null) : null;
        // The request's event scope (ADR-132, playa-0i3qp.11.2.20), never the clock. An event
        // writes the member's participation in it and never creates one.
        const scope = await getRequestEventScope({ orgId, profileId: user.id, role: user.role }, "manage");
        const scopeError = apiEventScopeError(scope);
        if (scopeError) return scopeError;
        if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);
        try {
          await writeScopeFields(orgId, scope, id, { wantsBikeRental: action.wantsBikeRental, bikeTypePreference });
        } catch (writeError) {
          if (writeError instanceof NotFoundError) return apiError("Member is not in this event", 404);
          // An archived event is read-only (ADR-132): an expected refusal, not a server failure.
          if (writeError instanceof EventReadOnlyError) {
            return NextResponse.json({ error: writeError.message, code: "EVENT_READ_ONLY" }, { status: 403 });
          }
          throw writeError;
        }

        return apiSuccess({
          success: true,
          action: "set_bike_interest",
          wantsBikeRental: action.wantsBikeRental,
          bikeTypePreference,
        });
      }
    }
  } catch (err) {
    logError(err, { action: "admin/members/[id]" });
    const message = err instanceof Error ? err.message : "Failed to update member";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/admin/members/:id
 * Removes a member and their related records.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;

    // Prevent self-deletion
    if (id === user.id) {
      return apiError("Cannot delete your own account", 400);
    }

    // Verify member exists
    const member = await dbAdmin.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
    });
    if (!member) return apiError("Member not found", 404);

    // One transaction: the profile and its referees in id order, then its applications, shift
    // signups and the profile (portal-data `deleteOrgProfile`).
    await deleteOrgProfile(dbAdmin, orgId, id);

    return apiSuccess({ success: true });
  } catch (err) {
    // A referral to this member landed mid-delete; nothing was deleted, so the client can retry.
    if (err instanceof ConflictError) return apiError(err.message, 409);
    logError(err, { action: "admin/members/[id]" });
    const message = err instanceof Error ? err.message : "Failed to delete member";
    return apiError(message, 500);
  }
}
