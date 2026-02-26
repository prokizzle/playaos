import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getCampYear, getYearsAttended } from "@/lib/queries/camp-years";
import { createServiceClient } from "@/lib/supabase/server";

const VALID_ROLES = ["applicant", "member", "admin", "super_admin"] as const;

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
  adminTitle: z.string().optional().nullable(),
});

const updateAdminRolesSchema = z.object({
  action: z.literal("update_admin_roles"),
  adminRoles: z.array(z.string()),
});

const actionSchema = z.discriminatedUnion("action", [
  updateRoleSchema,
  updateStatusSchema,
  editProfileSchema,
  updateAdminRolesSchema,
]);

/**
 * GET /api/admin/members/:id
 * Returns full member profile for admin view.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!adminProfile || !["admin", "super_admin"].includes(adminProfile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const serviceClient = createServiceClient();
    const currentYear = new Date().getFullYear();

    const [profileResult, campYearResult, yearsAttended] = await Promise.all([
      serviceClient.from("profiles").select("*").eq("id", id).single(),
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
      adminTitle: member.admin_title,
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
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!adminProfile || !["admin", "super_admin"].includes(adminProfile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const body = await request.json();
    const validated = actionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const serviceClient = createServiceClient();

    // Verify member exists
    const { data: member } = await serviceClient.from("profiles").select("id, role, status").eq("id", id).single();
    if (!member) return apiError("Member not found", 404);

    const action = validated.data;

    switch (action.action) {
      case "update_role": {
        // Prevent non-super_admin from promoting to super_admin
        if (action.role === "super_admin" && adminProfile.role !== "super_admin") {
          return apiError("Only super admins can promote to super_admin", 403);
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
        const updates: Record<string, unknown> = {};
        if (action.firstName !== undefined) updates.first_name = action.firstName;
        if (action.lastName !== undefined) updates.last_name = action.lastName;
        if (action.phone !== undefined) updates.phone = action.phone;
        if (action.playaName !== undefined) updates.playa_name = action.playaName;
        if (action.bio !== undefined) updates.bio = action.bio;
        if (action.adminTitle !== undefined) updates.admin_title = action.adminTitle;

        if (Object.keys(updates).length === 0) {
          return apiError("No fields to update", 400);
        }

        const { error: updateError } = await serviceClient.from("profiles").update(updates).eq("id", id);
        if (updateError) throw updateError;

        return apiSuccess({ success: true, action: "edit_profile" });
      }

      case "update_admin_roles": {
        const { error: updateError } = await serviceClient
          .from("profiles")
          .update({ admin_roles: action.adminRoles })
          .eq("id", id);
        if (updateError) throw updateError;

        return apiSuccess({ success: true, action: "update_admin_roles", adminRoles: action.adminRoles });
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
 * Removes a member and their auth account.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!adminProfile || !["admin", "super_admin"].includes(adminProfile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;

    // Prevent self-deletion
    if (id === user.id) {
      return apiError("Cannot delete your own account", 400);
    }

    const serviceClient = createServiceClient();

    // Verify member exists
    const { data: member } = await serviceClient.from("profiles").select("id").eq("id", id).single();
    if (!member) return apiError("Member not found", 404);

    // Delete related records
    await serviceClient.from("applications").delete().eq("user_id", id);
    await serviceClient.from("shift_signups").delete().eq("user_id", id);

    // Delete auth user (cascades to profile)
    const { error: deleteError } = await serviceClient.auth.admin.deleteUser(id);
    if (deleteError) throw deleteError;

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "admin/members/[id]" });
    const message = err instanceof Error ? err.message : "Failed to delete member";
    return apiError(message, 500);
  }
}
