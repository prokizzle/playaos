import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { checkAllGates, type GateCheckInput } from "./index";

export interface MemberReadiness {
  id: string;
  name: string | null;
  email: string;
  role: string;
  status: string;
  readinessPercent: number;
  gateResults: ReturnType<typeof checkAllGates>;
  onboarding: {
    whatsappJoined: boolean;
    meownualAcknowledged: boolean;
    bikeRentalInterest: boolean | null;
  };
  outstandingItems: string[];
}

type ReadinessRow = {
  id: string;
  name: string | null;
  email: string;
  role: string;
  status: string;
  phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  dietary_restrictions: string[] | null;
  tshirt_size: string | null;
  profile_photo_path: string | null;
  transport_mode: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  whatsapp_joined_at: string | null;
  meownual_acknowledged_at: string | null;
  bike_rental_interest: boolean | null;
  has_paid_base_dues: boolean;
  has_paid_rv_dues: boolean;
  has_signed_waiver: boolean;
  rv_length_ft: number | null;
  rv_amperage: number | null;
  is_rv_dues_responsible: boolean;
  scheduling_type: string | null;
  external_scheduling_url: string | null;
  has_google_token: boolean;
};

/**
 * Fetch readiness data for all active/approved members in bulk.
 * Delegates to the fetch_all_member_readiness Postgres RPC which performs the
 * LATERAL join and EXISTS sub-query that are too complex for PostgREST.
 */
export async function fetchAllMemberReadiness(): Promise<MemberReadiness[]> {
  const year = new Date().getFullYear();
  const admin = createServiceClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // biome-ignore lint/suspicious/noExplicitAny: RPC not yet in generated types
  const { data, error } = await (admin as any).rpc("fetch_all_member_readiness", { p_year: year });

  if (error) {
    logError(error, { action: "fetchAllMemberReadiness" });
    throw error;
  }

  const rows = (data ?? []) as ReadinessRow[];

  return rows.map((row) => {
    const isAdmin = row.role === "admin";

    const schedulingType = row.scheduling_type || "google";
    const hasInterviewerSetup =
      isAdmin && row.scheduling_type !== null
        ? schedulingType === "google"
          ? row.has_google_token
          : schedulingType === "manual"
            ? true
            : !!row.external_scheduling_url
        : false;

    const input: GateCheckInput = {
      hasPaidBaseDues: row.has_paid_base_dues,
      hasPaidRvDues: row.has_paid_rv_dues,
      ownsRvShelter: row.is_rv_dues_responsible,
      hasSignedWaiver: row.has_signed_waiver,
      arrivalDate: row.arrival_date,
      departureDate: row.departure_date,
      rvLengthFt: row.rv_length_ft,
      rvAmperage: row.rv_amperage,
      name: row.name,
      phone: row.phone,
      emergencyContactName: row.emergency_contact_name,
      emergencyContactPhone: row.emergency_contact_phone,
      dietaryRestrictions: row.dietary_restrictions,
      tshirtSize: row.tshirt_size,
      hasProfilePhoto: !!row.profile_photo_path,
      transportMode: row.transport_mode,
      isAdmin,
      hasInterviewerSetup,
    };

    const gateResults = checkAllGates(input);

    const onboarding = {
      whatsappJoined: !!row.whatsapp_joined_at,
      meownualAcknowledged: !!row.meownual_acknowledged_at,
      bikeRentalInterest: row.bike_rental_interest,
    };

    const outstandingItems: string[] = [];
    for (const gate of [
      gateResults.active,
      gateResults.photo,
      gateResults.profile,
      gateResults.shift,
      gateResults.shelter,
      gateResults.admin,
    ]) {
      for (const req of gate.requirements) {
        if (req.status !== "complete") {
          outstandingItems.push(req.label);
        }
      }
    }
    if (!onboarding.whatsappJoined) outstandingItems.push("Join WhatsApp");
    if (!onboarding.meownualAcknowledged) outstandingItems.push("Read Meownual");

    return {
      id: row.id,
      name: row.name || "Unknown",
      email: row.email || "",
      role: row.role || "member",
      status: row.status || "active",
      readinessPercent: gateResults.overallReadiness,
      gateResults,
      onboarding,
      outstandingItems,
    };
  });
}
