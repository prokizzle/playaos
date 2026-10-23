import type { SupabaseClient } from "@supabase/supabase-js";

import { RV_SHELTER_TYPES } from "@/lib/contracts/shelters";
import { logError } from "@/lib/errors/logger";
import { getMemberDuesStatus } from "@/lib/payments/member-dues-status";

import { checkActiveGate, checkAllGates, checkShelterGate, checkShiftGate, type GateCheckInput } from "./index";

/**
 * Fetch gate check input data from database
 */
export async function fetchGateCheckInput(supabase: SupabaseClient, userId: string): Promise<GateCheckInput> {
  const year = new Date().getFullYear();

  // Fetch profile for status and admin fields
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select(
      "name, phone, emergency_contact_name, emergency_contact_phone, dietary_restrictions, tshirt_size, role, profile_photo_path",
    )
    .eq("id", userId)
    .single();
  if (profileError) logError(profileError, { action: "fetchGateCheckInput.profile", extra: { userId } });

  // Fetch year-scoped fields from member_camp_years
  const { data: campYear, error: campYearError } = await supabase
    .from("member_camp_years")
    .select("arrival_date, departure_date, transport_mode")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();
  if (campYearError) logError(campYearError, { action: "fetchGateCheckInput.campYear", extra: { userId } });

  // Fetch dues status from the member_dues_status view (binary: paid or not)
  const { data: duesStatus, error: duesError } = await getMemberDuesStatus(supabase, userId);
  if (duesError) logError(duesError, { action: "fetchGateCheckInput.duesStatus", extra: { userId } });

  // Check for signed waiver (document_type = 'required' with name containing 'waiver')
  const { data: signedWaiver, error: waiverError } = await supabase
    .from("documents")
    .select(
      `
      id,
      document_signatures!inner(
        id,
        user_id
      )
    `,
    )
    .eq("year", year)
    .eq("is_active", true)
    .eq("document_type", "required")
    .ilike("name", "%waiver%")
    .eq("document_signatures.user_id", userId)
    .limit(1);
  if (waiverError) logError(waiverError, { action: "fetchGateCheckInput.signedWaiver", extra: { userId } });

  // Check if user OWNS an RV shelter (not just assigned to one)
  // This is the key distinction: RV dues only required for the shelter OWNER
  const { data: ownedRvShelter, error: shelterError } = await supabase
    .from("shelters")
    .select("id, rv_length_ft, rv_amperage")
    .eq("owner_user_id", userId)
    .in("shelter_type", RV_SHELTER_TYPES)
    .eq("year", year)
    .limit(1);
  if (shelterError) logError(shelterError, { action: "fetchGateCheckInput.ownedRvShelter", extra: { userId } });

  // Check if user is admin and has interviewer setup
  const isAdmin = profile?.role === "admin";
  let hasInterviewerSetup = false;

  if (isAdmin) {
    // Check if they have interviewer record with scheduling configured
    const { data: interviewer } = await supabase
      .from("interviewers")
      .select("external_scheduling_url, scheduling_type")
      .eq("user_id", userId)
      .eq("is_active", true)
      .single();

    if (interviewer) {
      const schedulingType = (interviewer as { scheduling_type?: string }).scheduling_type || "google";
      const hasExternal = !!(interviewer as { external_scheduling_url?: string }).external_scheduling_url;

      if (schedulingType === "google") {
        // Check admin_google_tokens for Google connection
        const { data: tokens } = await supabase
          .from("admin_google_tokens")
          .select("user_id")
          .eq("user_id", userId)
          .single();
        hasInterviewerSetup = !!tokens;
      } else if (schedulingType === "manual") {
        hasInterviewerSetup = true;
      } else {
        hasInterviewerSetup = hasExternal;
      }
    }
  }

  // Get RV dimensions from owned shelter (if any)
  const ownedRv = ownedRvShelter?.[0] as {
    id?: string;
    rv_length_ft?: number;
    rv_amperage?: number;
  } | null;

  return {
    // Dues status (binary)
    hasPaidBaseDues: duesStatus?.has_paid_base_dues ?? false,
    hasPaidRvDues: duesStatus?.has_paid_rv_dues ?? false,
    ownsRvShelter: (ownedRvShelter?.length ?? 0) > 0,
    // Documents
    hasSignedWaiver: (signedWaiver?.length ?? 0) > 0,
    // Profile dates (from member_camp_years)
    arrivalDate: campYear?.arrival_date ?? null,
    departureDate: campYear?.departure_date ?? null,
    // RV dimensions (from owned shelter, for placement)
    rvLengthFt: ownedRv?.rv_length_ft ?? null,
    rvAmperage: ownedRv?.rv_amperage ?? null,
    // Profile fields
    name: profile?.name ?? null,
    phone: profile?.phone ?? null,
    emergencyContactName: profile?.emergency_contact_name ?? null,
    emergencyContactPhone: profile?.emergency_contact_phone ?? null,
    dietaryRestrictions: profile?.dietary_restrictions ?? null,
    tshirtSize: profile?.tshirt_size ?? null,
    hasProfilePhoto: !!profile?.profile_photo_path,
    transportMode: campYear?.transport_mode ?? null,
    // Admin fields
    isAdmin,
    hasInterviewerSetup,
  };
}

/**
 * Get all gate statuses for a user
 */
export async function getGateStatuses(supabase: SupabaseClient, userId: string) {
  const input = await fetchGateCheckInput(supabase, userId);
  return checkAllGates(input);
}

/**
 * Check if active gate is unlocked (dues paid + waiver signed)
 */
export async function isActiveGateUnlocked(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const input = await fetchGateCheckInput(supabase, userId);
  return checkActiveGate(input).status === "unlocked";
}

/**
 * Check if shift gate is unlocked (dates set)
 */
export async function isShiftGateUnlocked(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const input = await fetchGateCheckInput(supabase, userId);
  return checkShiftGate(input).status === "unlocked";
}

/**
 * Check if shelter gate is unlocked (RV requirements met if applicable)
 */
export async function isShelterGateUnlocked(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const input = await fetchGateCheckInput(supabase, userId);
  return checkShelterGate(input).status === "unlocked";
}
