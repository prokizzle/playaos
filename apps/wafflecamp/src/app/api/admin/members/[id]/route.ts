import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { adminMemberStatusInput } from "@/lib/playaos/domains/admin-member-input";
import { toMobileProfile } from "@/lib/playaos/domains/mobile-profile";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import type { Database } from "@/types/database";

type ProfileUpdate = Database["public"]["Tables"]["profiles"]["Update"];

import { ADMIN_ROLES, isSuperAdmin } from "@/lib/auth/abilities";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { ADMIN_LEVEL_ROLES, getProfileById, hasProfileRole, PROFILE_FIELDS } from "@/lib/queries";
import { BIKE_TYPES } from "@/lib/queries/bike-interest";
import { getCampYear, getYearsAttended, upsertCampYear } from "@/lib/queries/camp-years";
import { cleanupProfileForeignKeys } from "@/lib/queries/profile-cleanup";
import { createServiceClient } from "@/lib/supabase/server";

async function apiAdmin(request: NextRequest) {
  const domains = getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");
  const member = await domains.session.getCurrentMember();
  return { domains, member, isAdmin: member?.role === "admin" || member?.role === "super_admin" };
}

const VALID_ROLES = ["applicant", "member", "admin"] as const;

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
  adminRoles: z.array(z.enum(ADMIN_ROLES)),
});

const setBikeInterestSchema = z.object({
  action: z.literal("set_bike_interest"),
  wantsBikeRental: z.boolean(),
  bikeTypePreference: z.enum(BIKE_TYPES).optional(),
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
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, true) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);
  if (error || !user || (!playaosAuth && !supabase)) return apiError(error || "Unauthorized", 401);

  try {
    if (resolveBackend("members") === "playaos") {
      const { domains, isAdmin } = playaosAuth ? { ...playaosAuth, isAdmin: true } : await apiAdmin(request);
      if (!isAdmin) return apiError("Admin access required", 403);
      const { id } = await params;
      const profile = await domains.members.adminDetail(id, new Date().getFullYear());
      return apiSuccess({
        ...toMobileProfile(profile),
        firstName: profile.first_name,
        lastName: profile.last_name,
        playaName: profile.playa_name,
        arrivalTime: profile.arrival_time ?? null,
        departureTime: profile.departure_time ?? null,
        departureTransportMode: profile.departure_transport_mode ?? null,
        burnerBusDepartureDate: profile.burner_bus_departure_date ?? null,
        burnerBusDepartureTime: profile.burner_bus_departure_time ?? null,
        socialMedia: profile.social_media,
        showSocialsInDirectory: profile.show_socials_in_directory,
        directoryNameDisplay: profile.directory_name_display,
        homeCity: profile.home_city,
        teamInterests: profile.team_interests,
        invitedAt: profile.invited_at ?? null,
      });
    }
    if (!supabase) return apiError("Unauthorized", 401);

    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { id } = await params;
    const serviceClient = createServiceClient();
    const currentYear = new Date().getFullYear();

    const [profileResult, campYearResult, yearsAttended] = await Promise.all([
      getProfileById(serviceClient, id, PROFILE_FIELDS.full),
      getCampYear(serviceClient, id, currentYear),
      getYearsAttended(serviceClient, id),
    ]);

    const member = profileResult.data;
    const campYear = campYearResult.data;

    if (profileResult.error || !member) {
      return apiError("Member not found", 404);
    }

    return apiSuccess({
      id: member.id,
      name: member.name,
      firstName: member.first_name,
      lastName: member.last_name,
      email: member.email,
      phone: member.phone,
      role: member.role,
      status: member.status,
      adminRoles: member.admin_roles,
      playaName: member.playa_name,
      bio: member.bio,
      profilePhotoUrl: member.profile_photo_path,
      isAttendingThisYear: campYear !== null,
      // Travel (from member_camp_years)
      arrivalDate: campYear?.arrival_date ?? null,
      departureDate: campYear?.departure_date ?? null,
      arrivalTime: campYear?.arrival_time ?? null,
      departureTime: campYear?.departure_time ?? null,
      transportMode: campYear?.transport_mode ?? null,
      departureTransportMode: campYear?.departure_transport_mode ?? null,
      burnerBusDepartureDate: campYear?.burner_bus_departure_date ?? null,
      burnerBusDepartureTime: campYear?.burner_bus_departure_time ?? null,
      isBuildWeek: campYear?.is_build_week ?? null,
      buildArrivalDate: campYear?.build_arrival_date ?? null,
      isStrike: campYear?.is_strike ?? null,
      // Preferences (profile-level)
      dietaryRestrictions: member.dietary_restrictions,
      otherAllergies: member.other_allergies,
      hasEpipen: member.has_epipen,
      // Preferences (from member_camp_years)
      wantsBikeRental: campYear?.wants_bike_rental ?? null,
      bikeTypePreference: campYear?.bike_type_preference ?? null,
      tshirtSize: member.tshirt_size,
      cookOrCleanPreference: campYear?.cook_or_clean_preference ?? null,
      // Social
      socialMedia: member.social_media,
      showSocialsInDirectory: member.show_socials_in_directory,
      directoryNameDisplay: member.directory_name_display,
      // Emergency
      emergencyContactName: member.emergency_contact_name,
      emergencyContactRelationship: member.emergency_contact_relationship,
      emergencyContactPhone: member.emergency_contact_phone,
      // Tickets (from member_camp_years)
      ticketStatus: campYear?.ticket_status ?? null,
      ticketConfirmationNumber: campYear?.ticket_confirmation_number ?? null,
      // Meta
      homeCity: member.home_city,
      birthday: member.birthday,
      yearsAttended,
      teamInterests: member.team_interests,
      invitedAt: member.invited_at,
      createdAt: member.created_at,
    });
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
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
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, true) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);
  if (error || !user || (!playaosAuth && !supabase)) return apiError(error || "Unauthorized", 401);

  try {
    if (resolveBackend("members") === "playaos") {
      const { domains, member, isAdmin } = playaosAuth ? { ...playaosAuth, isAdmin: true } : await apiAdmin(request);
      if (!isAdmin || !member) return apiError("Admin access required", 403);
      const { id } = await params;
      const parsed = actionSchema.safeParse(await request.json());
      if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
      const action = parsed.data;
      switch (action.action) {
        case "update_role":
          await domains.members.adminOperation({ action: "role", profileId: id, role: action.role });
          return apiSuccess({ success: true, action: action.action, role: action.role });
        case "update_status": {
          const status = adminMemberStatusInput.safeParse(action.status);
          if (!status.success) return apiError("Invalid member status", 400);
          await domains.members.adminOperation({ action: "status", profileId: id, status: status.data });
          return apiSuccess({ success: true, action: action.action, status: action.status });
        }
        case "update_admin_roles":
          if (!isSuperAdmin(member.adminRoles, member.isDeveloper))
            return apiError("Only super admins can modify admin roles", 403);
          await domains.members.adminOperation({ action: "admin_roles", profileId: id, adminRoles: action.adminRoles });
          return apiSuccess({ success: true, action: action.action, adminRoles: action.adminRoles });
        case "edit_profile": {
          const { action: _action, ...profile } = action;
          if (!Object.keys(profile).length) return apiError("No fields to update", 400);
          await domains.members.adminOperation({ action: "profile", profileId: id, profile });
          return apiSuccess({ success: true, action: action.action });
        }
        case "set_bike_interest": {
          if (action.wantsBikeRental && !action.bikeTypePreference)
            return apiError("bikeTypePreference required when wantsBikeRental is true", 400);
          if (!action.wantsBikeRental && action.bikeTypePreference)
            return apiError("Clear bikeTypePreference when wantsBikeRental is false", 400);
          const year = new Date().getFullYear();
          await domains.members.adminOperation({
            action: "bike_interest",
            profileId: id,
            year,
            wantsBikeRental: action.wantsBikeRental,
            bikeTypePreference: action.bikeTypePreference ?? null,
          });
          invalidate.bikeInterest();
          invalidate.memberProfile();
          invalidate.adminProfiles();
          return apiSuccess({ success: true, action: action.action, year });
        }
      }
    }
    if (!supabase) return apiError("Unauthorized", 401);

    const { data: adminProfile } = await getProfileById(supabase, user.id, "role, admin_roles, is_developer");
    if (!adminProfile?.role || !(ADMIN_LEVEL_ROLES as readonly string[]).includes(adminProfile.role)) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const body = await request.json();
    const validated = actionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const serviceClient = createServiceClient();

    // Verify member exists
    const { data: member } = await getProfileById(serviceClient, id, PROFILE_FIELDS.forAuth);
    if (!member) return apiError("Member not found", 404);

    const action = validated.data;
    const superAdmin = isSuperAdmin(
      (adminProfile.admin_roles as string[] | null) ?? [],
      adminProfile.is_developer === true,
    );

    switch (action.action) {
      case "update_role": {
        // Only super admins can promote users to admin
        if (action.role === "admin" && !superAdmin) {
          return apiError("Only super admins can promote to admin", 403);
        }

        const { error: updateError } = await serviceClient.from("profiles").update({ role: action.role }).eq("id", id);
        if (updateError) throw updateError;

        return apiSuccess({ success: true, action: "update_role", role: action.role });
      }

      case "update_status": {
        const { error: updateError } = await serviceClient
          .from("profiles")
          .update({ status: action.status })
          .eq("id", id);
        if (updateError) throw updateError;

        return apiSuccess({ success: true, action: "update_status", status: action.status });
      }

      case "edit_profile": {
        const updates: ProfileUpdate = {};
        if (action.firstName !== undefined) updates.first_name = action.firstName;
        if (action.lastName !== undefined) updates.last_name = action.lastName;
        if (action.phone !== undefined) updates.phone = action.phone;
        if (action.playaName !== undefined) updates.playa_name = action.playaName;
        if (action.bio !== undefined) updates.bio = action.bio;

        if (Object.keys(updates).length === 0) {
          return apiError("No fields to update", 400);
        }

        const { error: updateError } = await serviceClient.from("profiles").update(updates).eq("id", id);
        if (updateError) throw updateError;

        return apiSuccess({ success: true, action: "edit_profile" });
      }

      case "update_admin_roles": {
        if (!superAdmin) {
          return apiError("Only super admins can modify admin roles", 403);
        }

        const { error: updateError } = await serviceClient
          .from("profiles")
          .update({ admin_roles: action.adminRoles })
          .eq("id", id);
        if (updateError) throw updateError;

        return apiSuccess({ success: true, action: "update_admin_roles", adminRoles: action.adminRoles });
      }

      case "set_bike_interest": {
        if (action.wantsBikeRental && !action.bikeTypePreference) {
          return apiError("bikeTypePreference required when wantsBikeRental is true", 400);
        }
        if (!action.wantsBikeRental && action.bikeTypePreference) {
          return apiError("Clear bikeTypePreference when wantsBikeRental is false", 400);
        }
        const year = new Date().getFullYear();
        const { error: upsertError } = await upsertCampYear(serviceClient, id, year, {
          wants_bike_rental: action.wantsBikeRental,
          bike_type_preference: action.wantsBikeRental ? action.bikeTypePreference : null,
        });
        if (upsertError) throw upsertError;
        invalidate.bikeInterest();
        invalidate.memberProfile();
        invalidate.adminProfiles();
        return apiSuccess({ success: true, action: "set_bike_interest", year });
      }
    }
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    logError(err, { action: "admin/members/[id]" });
    const message = err instanceof Error ? err.message : "Failed to update member";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/admin/members/:id
 * Removes a member and their auth account.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, true) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);
  if (error || !user || (!playaosAuth && !supabase)) return apiError(error || "Unauthorized", 401);

  try {
    if (resolveBackend("members") === "playaos") {
      const { domains, member, isAdmin } = playaosAuth ? { ...playaosAuth, isAdmin: true } : await apiAdmin(request);
      if (!isAdmin || !member) return apiError("Admin access required", 403);
      const { id } = await params;
      if (id === member.id) return apiError("Cannot delete your own account", 400);
      await domains.members.adminOperation({ action: "delete", profileId: id });
      return apiSuccess({ success: true });
    }
    if (!supabase) return apiError("Unauthorized", 401);

    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { id } = await params;

    // Prevent self-deletion
    if (id === user.id) {
      return apiError("Cannot delete your own account", 400);
    }

    const serviceClient = createServiceClient();

    // Verify member exists
    const { data: member } = await getProfileById(serviceClient, id, "id");
    if (!member) return apiError("Member not found", 404);

    // Clean up NO ACTION FK references before deleting auth user
    await cleanupProfileForeignKeys(serviceClient, [id], "admin/members/[id]");

    // Delete auth user (cascades to profile)
    const { error: deleteError } = await serviceClient.auth.admin.deleteUser(id);
    if (deleteError) throw deleteError;

    return apiSuccess({ success: true });
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    logError(err, { action: "admin/members/[id]" });
    const message = err instanceof Error ? err.message : "Failed to delete member";
    return apiError(message, 500);
  }
}
