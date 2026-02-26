"use server";

import type { ProfileFormData } from "@/app/(portal)/member/profile/actions";
import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { assertValidProfileStatus, assertValidProfileTransition, type ProfileStatus } from "@/lib/contracts";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { logError, logInfo } from "@/lib/errors/logger";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

export async function getProfiles(filters?: {
  role?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const supabase = createServiceClient();
  const page = filters?.page ?? 0;
  const pageSize = filters?.pageSize ?? 20;
  const from = page * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("profiles")
    .select("id, name, email, phone, role, status, admin_roles, invited_at, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (filters?.role && filters.role !== "all") {
    query = query.eq("role", filters.role);
  }

  if (filters?.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters?.search) {
    query = query.or(`name.ilike.%${filters.search}%,email.ilike.%${filters.search}%`);
  }

  const { data, error, count } = await query;

  if (error) {
    logError(error, { action: "getProfiles" });
    return { data: [], total: 0 };
  }

  return { data: data ?? [], total: count ?? 0 };
}

// Keep the old function name as an alias for backward compatibility
export const getMembers = getProfiles;

export async function updateProfileRole(profileId: string, role: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  const { error } = await supabase.from("profiles").update({ role }).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  identifyFromDb(profileId);
  track(user.id, EVENTS.PROFILE_ROLE_UPDATED, { profileId, role });
  return { success: true };
}

// Alias for backward compatibility
export const updateMemberRole = updateProfileRole;

export async function updateProfileStatus(profileId: string, status: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Contract: Validate the target status is a known value
  try {
    assertValidProfileStatus(status);
  } catch {
    return { error: `Invalid status: ${status}` };
  }

  const supabase = createServiceClient();

  // Fetch current status to validate the transition
  const { data: profile } = await supabase.from("profiles").select("status").eq("id", profileId).single();

  if (!profile) {
    return { error: "Profile not found" };
  }

  // Contract: Validate status transition
  try {
    assertValidProfileTransition(profile.status as ProfileStatus, status);
  } catch (e) {
    return { error: (e as Error).message };
  }

  const { error } = await supabase.from("profiles").update({ status }).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  identifyFromDb(profileId);
  track(user.id, EVENTS.PROFILE_STATUS_UPDATED, { profileId, status });
  return { success: true };
}

// Alias for backward compatibility
export const updateMemberStatus = updateProfileStatus;

export async function updateProfile(
  profileId: string,
  data: { first_name?: string; last_name?: string; phone?: string | null },
) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  const updates: { first_name?: string; last_name?: string; phone?: string | null } = {};
  if (data.first_name !== undefined) updates.first_name = data.first_name;
  if (data.last_name !== undefined) updates.last_name = data.last_name;
  if (data.phone !== undefined) updates.phone = data.phone;

  if (Object.keys(updates).length === 0) {
    return { success: true };
  }

  const { error } = await supabase.from("profiles").update(updates).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  identifyFromDb(profileId);
  track(user.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
  return { success: true };
}

export async function updateAdminRoles(profileId: string, adminRoles: string[]) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  const { error } = await supabase.from("profiles").update({ admin_roles: adminRoles }).eq("id", profileId);

  if (error) {
    return { error: error.message };
  }

  invalidate.adminProfiles();
  return { success: true };
}

export async function inviteUser(formData: FormData) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const firstName = formData.get("first_name") as string;
  const lastName = formData.get("last_name") as string;
  const email = formData.get("email") as string;
  const phone = formData.get("phone") as string;
  const role = formData.get("role") as string;
  const status = formData.get("status") as string;

  const virginBurner = formData.get("virgin_burner") === "on";
  const sendInvite = formData.get("send_invite") === "on";
  const supabase = createServiceClient();

  const userData = {
    name: `${firstName} ${lastName}`.trim(),
    phone: phone || null,
  };

  // inviteUserByEmail sends an email; createUser does not
  const { data: newUser, error: createError } = sendInvite
    ? await supabase.auth.admin.inviteUserByEmail(email, { data: userData })
    : await supabase.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: userData,
      });

  if (createError) {
    if (createError.message.includes("already been registered")) {
      return { error: "A user with this email already exists" };
    }
    return { error: createError.message };
  }

  // Update the profile that was auto-created by the trigger
  if (newUser.user) {
    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        first_name: firstName,
        last_name: lastName,
        phone: phone || null,
        role,
        status,
        burning_man_before: !virginBurner,
      } as never)
      .eq("id", newUser.user.id);

    if (updateError) {
      logError(updateError, { action: "inviteUser.updateProfile" });
    }
  }

  invalidate.adminProfiles();
  track(user.id, EVENTS.USER_INVITED, { email });
  return { success: true };
}

// Alias for backward compatibility
export const createMember = inviteUser;

export async function updateProfileFull(profileId: string, data: ProfileFormData) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Fetch current profile for diff computation
      const { data: before } = await supabase.from("profiles").select("*").eq("id", profileId).single();

      // Split into profile fields and year-scoped camp year fields
      const updates = {
        first_name: data.first_name,
        last_name: data.last_name,
        phone: data.phone || null,
        playa_name: data.playa_name || null,
        emergency_contact_name: data.emergency_contact_name || null,
        emergency_contact_relationship: data.emergency_contact_relationship || null,
        emergency_contact_phone: data.emergency_contact_phone || null,
        birthday: data.birthday || null,
        dietary_restrictions: data.dietary_restrictions || [],
        other_allergies: data.other_allergies || null,
        has_epipen: data.has_epipen || false,
        tshirt_size: data.tshirt_size || null,
        admin_title: data.admin_title || null,
        bio: data.bio || null,
        referred_by_user_id: data.referred_by_user_id || null,
        social_media: data.social_media || null,
        show_socials_in_directory: data.show_socials_in_directory || false,
        directory_name_display: data.directory_name_display || "name",
        team_interests: data.team_interests || [],
        home_city: data.home_city || null,
      };

      // Year-scoped fields go to member_camp_years
      const currentYear = new Date().getFullYear();
      const campYearFields = {
        arrival_date: data.arrival_date || null,
        departure_date: data.departure_date || null,
        arrival_time: data.arrival_time || null,
        departure_time: data.departure_time || null,
        is_build_week: data.is_build_week || false,
        build_arrival_date: data.build_arrival_date || null,
        is_strike: data.is_strike || false,
        transport_mode: data.transport_mode === "unsure" ? null : data.transport_mode || null,
        burner_bus_arrival_date: data.burner_bus_arrival_date || null,
        burner_bus_arrival_time: data.burner_bus_arrival_time || null,
        burner_air_arrival_date: data.burner_air_arrival_date || null,
        burner_air_arrival_time: data.burner_air_arrival_time || null,
        burner_air_departure_date: data.burner_air_departure_date || null,
        burner_air_departure_time: data.burner_air_departure_time || null,
        private_plane_arrival_date: data.private_plane_arrival_date || null,
        private_plane_arrival_time: data.private_plane_arrival_time || null,
        private_plane_departure_date: data.private_plane_departure_date || null,
        private_plane_departure_time: data.private_plane_departure_time || null,
        container_service: data.container_service || null,
        container_item_count: data.container_item_count || 0,
        container_shipping_notes: data.container_shipping_notes || null,
        wants_bike_rental: data.wants_bike_rental || false,
        bike_type_preference: data.bike_type_preference || null,
        cook_or_clean_preference: data.cook_or_clean_preference || null,
      };

      const result = await supabase
        .from("profiles")
        .update(updates as never)
        .eq("id", profileId);

      unwrapMutation(result);

      // Upsert year-scoped fields to member_camp_years
      await upsertCampYear(supabase, profileId, currentYear, campYearFields);

      // Compute diff and insert audit log
      if (before) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        for (const [key, newVal] of Object.entries(updates)) {
          const oldVal = (before as Record<string, unknown>)[key];
          if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            changes[key] = { from: oldVal, to: newVal };
          }
        }
        if (Object.keys(changes).length > 0) {
          await supabase.from("profile_edit_logs").insert({
            profile_id: profileId,
            editor_user_id: user.id,
            changes: changes as Record<string, Json>,
          });
        }
      }

      logInfo(`Admin ${user.id} updated profile ${profileId}`, {
        action: "updateProfileFull",
        extra: { adminId: user.id, profileId },
      });

      invalidate.adminProfiles();
      invalidate.memberProfile();
      track(user.id, EVENTS.PROFILE_UPDATED_ADMIN, { profileId });
    },
    { action: "updateProfileFull" },
  );
}

export async function getProfileEditHistory(profileId: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return [];
  }

  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("profile_edit_logs")
    .select("id, editor_user_id, changes, created_at")
    .eq("profile_id", profileId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error || !data) {
    if (error) logError(error, { action: "getProfileEditHistory" });
    return [];
  }

  // Resolve editor names
  if (data.length === 0) return [];

  const editorIds = [...new Set(data.map((d) => d.editor_user_id))];
  const { data: editors } = await supabase.from("profiles").select("id, name").in("id", editorIds);

  const editorMap = new Map((editors ?? []).map((e) => [e.id, e.name ?? "Unknown"]));

  return data.map((log) => ({
    id: log.id,
    editorName: editorMap.get(log.editor_user_id) ?? "Unknown",
    changes: log.changes as Record<string, { from: unknown; to: unknown }>,
    createdAt: log.created_at,
  }));
}

export async function getProfileById(profileId: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return null;
  }

  const supabase = createServiceClient();

  const { data: profile, error } = await supabase.from("profiles").select("*").eq("id", profileId).single();

  if (error) {
    logError(error, { action: "getProfileById" });
    return null;
  }

  return profile;
}

export async function deleteProfile(profileId: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  // Fetch email before deleting — needed for Resend contact cleanup
  const { data: profile } = await supabase.from("profiles").select("email").eq("id", profileId).single();

  // Delete related records first (cascades should handle most, but being explicit)
  await supabase.from("applications").delete().eq("user_id", profileId);
  await supabase.from("shift_signups").delete().eq("user_id", profileId);

  // Delete the auth user (this will cascade delete the profile)
  const { error } = await supabase.auth.admin.deleteUser(profileId);

  if (error) {
    return { error: error.message };
  }

  // Fire-and-forget: remove from Resend contact list without delaying the response
  if (profile?.email && process.env.RESEND_API_KEY) {
    const { enqueueResendFireAndForget, getResend } = await import("@/lib/email/resend-client");
    const resend = getResend();
    enqueueResendFireAndForget(() => resend.contacts.remove({ email: profile.email }));
  }

  invalidate.adminProfiles();
  track(user.id, EVENTS.PROFILE_DELETED, { profileId });
  return { success: true };
}

// Alias for backward compatibility
export const deleteMember = deleteProfile;
