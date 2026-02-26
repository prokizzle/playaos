"use server";

import { z } from "zod";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { type AttendanceResponse, getYearsAttended, upsertCampYear } from "@/lib/queries/camp-years";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import type { Profile } from "./profile.types";

const profileSchema = z.object({
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  phone: z.string().optional(),
  referred_by_user_id: z.string().nullable().optional(),
  emergency_contact_name: z.string().optional(),
  emergency_contact_relationship: z.string().optional(),
  emergency_contact_phone: z.string().optional(),
  birthday: z.string().optional(),
  arrival_date: z.string().optional(),
  arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  departure_date: z.string().optional(),
  departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  is_build_week: z.boolean().optional(),
  build_arrival_date: z.string().optional(),
  is_strike: z.boolean().optional(),
  transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_arrival_date: z.string().optional(),
  burner_bus_arrival_time: z.string().optional(),
  burner_air_arrival_date: z.string().optional(),
  burner_air_arrival_time: z.string().optional(),
  burner_air_departure_date: z.string().optional(),
  burner_air_departure_time: z.string().optional(),
  private_plane_arrival_date: z.string().optional(),
  private_plane_arrival_time: z.string().optional(),
  private_plane_departure_date: z.string().optional(),
  private_plane_departure_time: z.string().optional(),
  departure_transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_departure_date: z.string().optional(),
  burner_bus_departure_time: z.string().optional(),
  container_service: z.string().optional(),
  container_item_count: z.number().optional(),
  container_shipping_notes: z.string().optional(),
  dietary_restrictions: z.array(z.string()).optional(),
  other_allergies: z.string().optional(),
  has_epipen: z.boolean().optional(),
  wants_bike_rental: z.boolean().optional(),
  bike_type_preference: z.enum(["ebike", "pedal"]).optional(),
  tshirt_size: z.string().optional(),
  cook_or_clean_preference: z.enum(["cook", "clean", "no_preference"]).optional(),
  team_interests: z.array(z.string()).optional(),
  admin_title: z.string().optional(),
  playa_name: z.string().max(50, "Playa name must be 50 characters or less").optional(),
  bio: z.string().max(500, "Bio must be 500 characters or less").optional(),
  home_city: z.string().optional(),
  social_media: z
    .object({
      instagram: z.string().optional(),
      twitter: z.string().optional(),
      tiktok: z.string().optional(),
      facebook: z.string().optional(),
    })
    .optional(),
  show_socials_in_directory: z.boolean().optional(),
  directory_name_display: z.enum(["name", "playa_name", "both"]).optional(),
  attendance_response: z.enum(["attending", "not_attending", "undecided"]).optional(),
  years_attended: z.array(z.number()).optional(),
});

export type ProfileFormData = z.infer<typeof profileSchema>;

export async function updateProfile(data: ProfileFormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const validated = profileSchema.safeParse(data);
  if (!validated.success) {
    return { error: validated.error.errors[0].message };
  }

  const currentYear = new Date().getFullYear();

  // Fetch old profile and camp year to detect logistics field changes
  const [{ data: oldProfile }, { data: oldCampYear }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("member_camp_years").select("*").eq("user_id", user.id).eq("year", currentYear).maybeSingle(),
  ]);

  // Write profile-only fields and year-scoped fields in parallel
  const [profileResult, campYearResult] = await Promise.all([
    supabase
      .from("profiles")
      .update({
        first_name: validated.data.first_name,
        last_name: validated.data.last_name,
        phone: validated.data.phone || null,
        emergency_contact_name: validated.data.emergency_contact_name || null,
        emergency_contact_relationship: validated.data.emergency_contact_relationship || null,
        emergency_contact_phone: validated.data.emergency_contact_phone || null,
        birthday: validated.data.birthday || null,
        dietary_restrictions: validated.data.dietary_restrictions || [],
        other_allergies: validated.data.other_allergies || null,
        has_epipen: validated.data.has_epipen || false,
        tshirt_size: validated.data.tshirt_size || null,
        team_interests: validated.data.team_interests || [],
        admin_title: validated.data.admin_title || null,
        playa_name: validated.data.playa_name || null,
        bio: validated.data.bio || null,
        home_city: validated.data.home_city || null,
        referred_by_user_id: validated.data.referred_by_user_id || null,
        social_media: validated.data.social_media || null,
        show_socials_in_directory: validated.data.show_socials_in_directory || false,
        directory_name_display: validated.data.directory_name_display || "name",
      } as never)
      .eq("id", user.id),
    upsertCampYear(supabase, user.id, currentYear, {
      arrival_date: validated.data.arrival_date || null,
      arrival_time: validated.data.arrival_time || null,
      departure_date: validated.data.departure_date || null,
      departure_time: validated.data.departure_time || null,
      is_build_week: validated.data.is_build_week || false,
      build_arrival_date: validated.data.build_arrival_date || null,
      is_strike: validated.data.is_strike || false,
      transport_mode: validated.data.transport_mode === "unsure" ? null : validated.data.transport_mode || null,
      burner_bus_arrival_date: validated.data.burner_bus_arrival_date || null,
      burner_bus_arrival_time: validated.data.burner_bus_arrival_time || null,
      burner_air_arrival_date: validated.data.burner_air_arrival_date || null,
      burner_air_arrival_time: validated.data.burner_air_arrival_time || null,
      burner_air_departure_date: validated.data.burner_air_departure_date || null,
      burner_air_departure_time: validated.data.burner_air_departure_time || null,
      private_plane_arrival_date: validated.data.private_plane_arrival_date || null,
      private_plane_arrival_time: validated.data.private_plane_arrival_time || null,
      private_plane_departure_date: validated.data.private_plane_departure_date || null,
      private_plane_departure_time: validated.data.private_plane_departure_time || null,
      departure_transport_mode:
        validated.data.departure_transport_mode === "unsure" ? null : validated.data.departure_transport_mode || null,
      burner_bus_departure_date: validated.data.burner_bus_departure_date || null,
      burner_bus_departure_time: validated.data.burner_bus_departure_time || null,
      container_service: validated.data.container_service || null,
      container_item_count: validated.data.container_item_count || 0,
      container_shipping_notes: validated.data.container_shipping_notes || null,
      wants_bike_rental: validated.data.wants_bike_rental || false,
      bike_type_preference: validated.data.bike_type_preference || null,
      cook_or_clean_preference: validated.data.cook_or_clean_preference || null,
      attendance_response: validated.data.attendance_response,
    }),
  ]);

  const error = profileResult.error || campYearResult.error;
  if (error) {
    return { error: error.message };
  }

  // Detect logistics field changes and notify admins
  if (oldProfile) {
    const old = { ...oldProfile, ...oldCampYear } as Record<string, unknown>;
    const logisticsFields = [
      { key: "arrival_date", label: "Arrival date" },
      { key: "arrival_time", label: "Arrival time" },
      { key: "departure_date", label: "Departure date" },
      { key: "departure_time", label: "Departure time" },
      { key: "is_build_week", label: "Build week" },
      { key: "build_arrival_date", label: "Build week arrival date" },
      { key: "is_strike", label: "Strike" },
      { key: "transport_mode", label: "Transport mode" },
      { key: "burner_bus_arrival_date", label: "Burner Bus arrival date" },
      { key: "burner_bus_arrival_time", label: "Burner Bus arrival time" },
      { key: "burner_air_arrival_date", label: "Burner Air arrival date" },
      { key: "burner_air_arrival_time", label: "Burner Air arrival time" },
      { key: "burner_air_departure_date", label: "Burner Air departure date" },
      { key: "burner_air_departure_time", label: "Burner Air departure time" },
      { key: "private_plane_arrival_date", label: "Private Plane arrival date" },
      { key: "private_plane_arrival_time", label: "Private Plane arrival time" },
      { key: "private_plane_departure_date", label: "Private Plane departure date" },
      { key: "private_plane_departure_time", label: "Private Plane departure time" },
      { key: "departure_transport_mode", label: "Departure transport mode" },
      { key: "burner_bus_departure_date", label: "Burner Bus departure date" },
      { key: "burner_bus_departure_time", label: "Burner Bus departure time" },
    ] as const;

    const changes: string[] = [];
    const updated = validated.data as Record<string, unknown>;
    for (const { key, label } of logisticsFields) {
      const oldVal = old[key] ?? null;
      const newVal = updated[key] ?? null;
      // Normalize falsy values to null for comparison
      const normalizedOld = oldVal === false || oldVal === "" ? null : oldVal;
      const normalizedNew = newVal === false || newVal === "" ? null : newVal;
      if (String(normalizedOld) !== String(normalizedNew)) {
        changes.push(`${label}: ${normalizedOld || "not set"} → ${normalizedNew || "not set"}`);
      }
    }

    if (changes.length > 0) {
      notifyAdminsOfMemberChange({
        memberName: `${validated.data.first_name} ${validated.data.last_name}`,
        memberId: user.id,
        changeType: "Travel Details",
        changeDetails: changes,
      });
    }
  }

  invalidate.memberProfile();
  identifyFromDb(user.id);
  track(user.id, EVENTS.PROFILE_UPDATED);
  return { success: true };
}

export async function getProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const currentYear = new Date().getFullYear();
  const [{ data: profile }, { data: campYear }, yearsAttended] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("member_camp_years").select("*").eq("user_id", user.id).eq("year", currentYear).maybeSingle(),
    getYearsAttended(supabase, user.id),
  ]);

  if (!profile) return null;
  const attendanceResponse =
    (campYear as { attendance_response?: AttendanceResponse | null } | null)?.attendance_response ?? null;
  return {
    ...profile,
    ...campYear,
    attendance_response: attendanceResponse,
    is_attending_this_year: attendanceResponse === "attending",
    years_attended: yearsAttended,
  };
}

// Alias for backward compatibility
export const getMember = getProfile;

export async function searchMembers(query: string) {
  if (query.length < 2) return [];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, name")
    .in("status", ["active", "pending"])
    .ilike("name", `%${query}%`)
    .neq("id", user?.id || "") // Exclude self
    .limit(5);

  return (
    profiles?.map((p) => ({
      id: p.id,
      displayName: p.name || "Unknown",
      fullName: p.name,
    })) || []
  );
}

export async function getReferrerById(userId: string) {
  if (!userId) return null;

  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("id, name").eq("id", userId).single();

  if (!profile) return null;

  return { id: profile.id, displayName: profile.name || "Unknown", fullName: profile.name };
}

export async function uploadPhoto(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const file = formData.get("photo") as File;
  if (!file || file.size === 0) {
    return { error: "No file selected" };
  }

  // Validate file type — only accept formats we can store with correct extensions
  const ALLOWED_MIME_TYPES: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };

  if (!ALLOWED_MIME_TYPES[file.type]) {
    return { error: "File must be a JPEG, PNG, or WebP image" };
  }

  // Validate file size (5MB max)
  if (file.size > 5 * 1024 * 1024) {
    return { error: "File must be less than 5MB" };
  }

  const fileExt = ALLOWED_MIME_TYPES[file.type];
  const fileName = `${user.id}.${fileExt}`;

  // Use service client for storage upload (RLS on storage can restrict user uploads)
  let serviceClient: ReturnType<typeof createServiceClient>;
  try {
    serviceClient = createServiceClient();
  } catch (e) {
    logError(e, { action: "uploadPhoto.createServiceClient" });
    return { error: "Photo upload is temporarily unavailable" };
  }

  const { error: uploadError } = await serviceClient.storage.from("photos").upload(fileName, file, { upsert: true });

  if (uploadError) {
    return { error: uploadError.message };
  }

  const {
    data: { publicUrl },
  } = serviceClient.storage.from("photos").getPublicUrl(fileName);

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ profile_photo_path: publicUrl })
    .eq("id", user.id);

  if (profileError) {
    logError(profileError, { action: "uploadPhoto.updateProfile" });
    return { error: "Photo was uploaded but failed to save to your profile. Please try again." };
  }

  invalidate.memberProfile();
  track(user.id, EVENTS.PROFILE_PHOTO_UPLOADED);
  return { success: true, url: publicUrl };
}

export async function updateCommunicationPreferences(emailMarketingOptIn: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const updateData: Record<string, unknown> = {
    email_marketing_opt_in: emailMarketingOptIn,
  };

  // Track opt-in/opt-out timestamps for legal compliance
  if (emailMarketingOptIn) {
    updateData.marketing_opt_in_at = new Date().toISOString();
  } else {
    updateData.marketing_opt_out_at = new Date().toISOString();
  }

  const { error } = await supabase.from("profiles").update(updateData).eq("id", user.id);

  if (error) {
    return { error: error.message };
  }

  invalidate.memberProfile();
  track(user.id, EVENTS.COMMUNICATION_PREFERENCES_UPDATED, { emailMarketingOptIn });
  return { success: true };
}

import type { AdminNotificationPrefs } from "@/components/member/admin-notification-preferences";

export async function updateAdminNotificationPreferences(prefs: AdminNotificationPrefs) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Verify user is an admin
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

  if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
    return { error: "Not authorized" };
  }

  const { error } = await supabase.from("profiles").update({ admin_notification_prefs: prefs }).eq("id", user.id);

  if (error) {
    return { error: error.message };
  }

  invalidate.memberProfile();
  return { success: true };
}
