import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getYearsAttended, upsertCampYear } from "@/lib/queries/camp-years";

const updateProfileSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").optional(),
  phone: z.string().optional().nullable(),
  birthday: z.string().optional().nullable(),
  bio: z.string().optional().nullable(),
  // Legacy emergency contact (deprecated)
  emergencyContact: z.string().optional().nullable(),
  // New structured emergency contact fields
  emergencyContactName: z.string().optional().nullable(),
  emergencyContactRelationship: z.string().optional().nullable(),
  emergencyContactPhone: z.string().optional().nullable(),
  // Attendance dates
  arrivalDate: z.string().optional().nullable(),
  departureDate: z.string().optional().nullable(),
  isBuildWeek: z.boolean().optional(),
  buildArrivalDate: z.string().optional().nullable(),
  isStrike: z.boolean().optional(),
  // Transport
  transportMode: z.enum(["driving", "flying", "burner_bus", "rideshare", "other"]).optional().nullable(),
  burnerBusArrivalDate: z.string().optional().nullable(),
  burnerBusArrivalTime: z.string().optional().nullable(),
  // Container shipping
  containerService: z.string().optional().nullable(),
  containerItemCount: z.number().optional().nullable(),
  otherAllergies: z.string().optional().nullable(),
  containerShippingNotes: z.string().optional().nullable(),
  // Bike rental
  wantsBikeRental: z.boolean().optional(),
  bikeTypePreference: z.enum(["ebike", "pedal"]).optional().nullable(),
  // Food & gear
  dietaryRestrictions: z.array(z.string()).optional(),
  hasEpipen: z.boolean().optional(),
  tshirtSize: z.string().optional().nullable(),
  cookOrCleanPreference: z.enum(["cook", "clean", "no_preference"]).optional().nullable(),
  // Push notifications
  onesignalSubscriptionId: z.string().optional().nullable(),
});

/**
 * GET /api/member/profile
 * Returns the full profile for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const currentYear = new Date().getFullYear();
    const [{ data: profile, error: profileError }, { data: campYear }, yearsAttended] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.from("member_camp_years").select("*").eq("user_id", user.id).eq("year", currentYear).maybeSingle(),
      getYearsAttended(supabase, user.id),
    ]);

    if (profileError || !profile) {
      return apiError("Profile not found", 404);
    }

    // Transform to camelCase for mobile consumption
    return apiSuccess({
      id: profile.id,
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      birthday: profile.birthday,
      bio: profile.bio,
      role: profile.role,
      status: profile.status,
      profilePhotoUrl: profile.profile_photo_path,
      referralCode: profile.referral_code,
      isAttendingThisYear: campYear !== null,
      createdAt: profile.created_at,
      // Emergency contact (legacy + new structured fields)
      emergencyContact: profile.emergency_contact,
      emergencyContactName: profile.emergency_contact_name,
      emergencyContactRelationship: profile.emergency_contact_relationship,
      emergencyContactPhone: profile.emergency_contact_phone,
      // Attendance dates
      arrivalDate: campYear?.arrival_date ?? null,
      departureDate: campYear?.departure_date ?? null,
      isBuildWeek: campYear?.is_build_week ?? null,
      buildArrivalDate: campYear?.build_arrival_date ?? null,
      isStrike: campYear?.is_strike ?? null,
      // Transport
      transportMode: campYear?.transport_mode ?? null,
      burnerBusArrivalDate: campYear?.burner_bus_arrival_date ?? null,
      burnerBusArrivalTime: campYear?.burner_bus_arrival_time ?? null,
      // Container shipping
      containerService: campYear?.container_service ?? null,
      containerItemCount: campYear?.container_item_count ?? null,
      containerShippingNotes: campYear?.container_shipping_notes ?? null,
      // Bike rental
      wantsBikeRental: campYear?.wants_bike_rental ?? null,
      bikeTypePreference: campYear?.bike_type_preference ?? null,
      // Food & gear
      dietaryRestrictions: profile.dietary_restrictions,
      otherAllergies: (profile as Record<string, unknown>).other_allergies as string | null,
      hasEpipen: profile.has_epipen,
      tshirtSize: profile.tshirt_size,
      cookOrCleanPreference: campYear?.cook_or_clean_preference ?? null,
      // Experience
      yearJoined: profile.year_joined,
      yearsAttended,
      is747Alumni: profile.is_747_alumni,
      // Admin fields
      adminTitle: profile.admin_title,
      adminRoles: profile.admin_roles,
      shiftCapabilities: profile.shift_capabilities,
      // Tickets
      ticketStatus: campYear?.ticket_status ?? null,
      ticketConfirmationNumber: campYear?.ticket_confirmation_number ?? null,
      ticketNotes: campYear?.ticket_notes ?? null,
      hasWillCallTicket: campYear?.has_will_call_ticket ?? null,
      // Push notifications
      onesignalSubscriptionId: profile.onesignal_subscription_id,
    });
  } catch (error) {
    logError(error, { action: "member/profile" });
    return apiError("Failed to fetch profile", 500);
  }
}

/**
 * PATCH /api/member/profile
 * Updates the profile for the authenticated member.
 */
export async function PATCH(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = updateProfileSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const data = validated.data;

    const profileData: Record<string, unknown> = {};
    const campYearData: Record<string, unknown> = {};

    // Profile fields
    if (data.name !== undefined) profileData.name = data.name;
    if (data.phone !== undefined) profileData.phone = data.phone;
    if (data.birthday !== undefined) profileData.birthday = data.birthday;
    if (data.bio !== undefined) profileData.bio = data.bio;
    // Emergency contact (legacy + new)
    if (data.emergencyContact !== undefined) profileData.emergency_contact = data.emergencyContact;
    if (data.emergencyContactName !== undefined) profileData.emergency_contact_name = data.emergencyContactName;
    if (data.emergencyContactRelationship !== undefined)
      profileData.emergency_contact_relationship = data.emergencyContactRelationship;
    if (data.emergencyContactPhone !== undefined) profileData.emergency_contact_phone = data.emergencyContactPhone;
    // Food & gear (profile-level)
    if (data.dietaryRestrictions !== undefined) profileData.dietary_restrictions = data.dietaryRestrictions;
    if (data.otherAllergies !== undefined) profileData.other_allergies = data.otherAllergies;
    if (data.hasEpipen !== undefined) profileData.has_epipen = data.hasEpipen;
    if (data.tshirtSize !== undefined) profileData.tshirt_size = data.tshirtSize;
    // Push notifications
    if (data.onesignalSubscriptionId !== undefined)
      profileData.onesignal_subscription_id = data.onesignalSubscriptionId;

    // Camp year fields
    if (data.arrivalDate !== undefined) campYearData.arrival_date = data.arrivalDate;
    if (data.departureDate !== undefined) campYearData.departure_date = data.departureDate;
    if (data.isBuildWeek !== undefined) campYearData.is_build_week = data.isBuildWeek;
    if (data.buildArrivalDate !== undefined) campYearData.build_arrival_date = data.buildArrivalDate;
    if (data.isStrike !== undefined) campYearData.is_strike = data.isStrike;
    if (data.transportMode !== undefined) campYearData.transport_mode = data.transportMode;
    if (data.burnerBusArrivalDate !== undefined) campYearData.burner_bus_arrival_date = data.burnerBusArrivalDate;
    if (data.burnerBusArrivalTime !== undefined) campYearData.burner_bus_arrival_time = data.burnerBusArrivalTime;
    if (data.containerService !== undefined) campYearData.container_service = data.containerService;
    if (data.containerItemCount !== undefined) campYearData.container_item_count = data.containerItemCount;
    if (data.containerShippingNotes !== undefined) campYearData.container_shipping_notes = data.containerShippingNotes;
    if (data.wantsBikeRental !== undefined) campYearData.wants_bike_rental = data.wantsBikeRental;
    if (data.bikeTypePreference !== undefined) campYearData.bike_type_preference = data.bikeTypePreference;
    if (data.cookOrCleanPreference !== undefined) campYearData.cook_or_clean_preference = data.cookOrCleanPreference;

    const results = await Promise.all([
      Object.keys(profileData).length > 0
        ? supabase.from("profiles").update(profileData).eq("id", user.id)
        : Promise.resolve({ error: null }),
      Object.keys(campYearData).length > 0
        ? upsertCampYear(supabase, user.id, new Date().getFullYear(), campYearData)
        : Promise.resolve({ error: null }),
    ]);

    const updateError = results[0].error || results[1].error;

    if (updateError) {
      return apiError(updateError.message, 500);
    }

    return apiSuccess({ success: true });
  } catch (error) {
    logError(error, { action: "member/profile" });
    return apiError("Failed to update profile", 500);
  }
}
