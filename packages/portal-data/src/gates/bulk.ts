import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";

import { isAdminRole } from "../contracts/profile-role";
import { getActiveYear } from "../queries/active-year";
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

/**
 * Fetch readiness data for all active/approved members in bulk.
 * Single JOIN query replaces 8 sequential Supabase calls.
 *
 * Caller must pass `orgId` from `requireAdminContext()` so this stays a
 * pure query helper without auth side effects.
 */
export async function fetchAllMemberReadiness(orgId: string): Promise<MemberReadiness[]> {
  const activeYear = await getActiveYear(orgId);
  // Fail explicitly when no active year is configured rather than fall back
  // to the server clock (§V.V3). A wrong-year query would silently return
  // misleading readiness data — empty is the correct unconfigured signal.
  if (!activeYear?.year) return [];
  const year = activeYear.year;

  type Row = {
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
    transport_mode: string | null;
    arrival_date: string | null;
    departure_date: string | null;
    /** Comma-joined admin_teams names for the active year (PLA-1127). */
    admin_title: string | null;
    whatsapp_joined_at: string | null;
    meownual_acknowledged_at: string | null;
    bike_rental_interest: boolean | null;
    has_paid_base_dues: boolean;
    has_paid_rv_dues: boolean;
    has_signed_waiver: boolean;
    rv_length_ft: number | null;
    rv_amperage: number | null;
    owns_rv_shelter: boolean;
    scheduling_type: string | null;
    external_scheduling_url: string | null;
    has_google_token: boolean;
  };

  const rows = await dbAdmin.execute<Row>(sql`
    SELECT
      p.id,
      p.name,
      p.email,
      p.role,
      p.status,
      p.phone,
      p.emergency_contact_name,
      p.emergency_contact_phone,
      p.dietary_restrictions,
      p.tshirt_size,
      mcy.transport_mode,
      mcy.arrival_date,
      mcy.departure_date,
      at.admin_title,
      p.whatsapp_joined_at,
      p.meownual_acknowledged_at,
      p.bike_rental_interest,
      COALESCE(ds.has_paid_base_dues, false) AS has_paid_base_dues,
      COALESCE(ds.has_paid_rv_dues, false) AS has_paid_rv_dues,
      EXISTS (
        SELECT 1 FROM document_signatures dsig
        JOIN documents doc ON doc.id = dsig.document_id
        WHERE dsig.user_id = p.id
          AND dsig.org_id = ${orgId}
          AND doc.org_id = ${orgId}
          AND doc.year = ${year}
          AND doc.is_active = true
          AND doc.published_at IS NOT NULL
          AND (
            doc.document_type = 'waiver'
            OR (doc.document_type = 'required' AND doc.name ILIKE '%waiver%')
          )
      ) AS has_signed_waiver,
      rv.rv_length_ft,
      rv.rv_amperage,
      -- Lateral join matches owner OR dues payer. Comparing to p.id isolates
      -- the actual owner so non-owner dues payers don't trigger RV-owner gate
      -- requirements (dimensions / fees).
      COALESCE(rv.owner_user_id = p.id, false) AS owns_rv_shelter,
      i.scheduling_type,
      i.external_scheduling_url,
      (gt.user_id IS NOT NULL) AS has_google_token
    FROM profiles p
    LEFT JOIN member_camp_years mcy ON mcy.user_id = p.id AND mcy.year = ${year} AND mcy.org_id = ${orgId}
    LEFT JOIN member_dues_status ds ON ds.user_id = p.id AND ds.year = ${year} AND ds.org_id = ${orgId}
    LEFT JOIN LATERAL (
      -- Comma-joined admin_teams names for this profile in the active year (PLA-1127
      -- — replaces the old free-text profiles.admin_title).
      SELECT string_agg(t.name, ', ' ORDER BY t.name) AS admin_title
      FROM admin_team_members atm
      JOIN admin_teams t ON t.id = atm.team_id AND t.org_id = ${orgId}
      WHERE atm.user_id = p.id AND atm.org_id = ${orgId} AND t.year = ${year}
    ) at ON true
    LEFT JOIN LATERAL (
      SELECT s.owner_user_id, s.rv_length_ft, s.rv_amperage
      FROM shelters s
      WHERE (s.owner_user_id = p.id OR s.rv_dues_payer_user_id = p.id)
        AND s.shelter_type IN ('rv', 'trailer')
        AND s.year = ${year}
        AND s.org_id = ${orgId}
      LIMIT 1
    ) rv ON true
    LEFT JOIN interviewers i ON i.user_id = p.id AND i.is_active = true AND i.org_id = ${orgId}
    LEFT JOIN admin_google_tokens gt ON gt.user_id = p.id AND gt.org_id = ${orgId}
    WHERE p.status IN ('active', 'approved')
      AND p.role IN ('member', 'admin', 'super_admin')
      AND p.org_id = ${orgId}
    ORDER BY p.name
  `);

  return [...rows].map((row) => {
    const isAdmin = isAdminRole(row.role);

    // Determine interviewer setup status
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
      ownsRvShelter: row.owns_rv_shelter,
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
      transportMode: row.transport_mode,
      isAdmin,
      adminTitle: row.admin_title,
      hasInterviewerSetup,
    };

    const gateResults = checkAllGates(input);

    const onboarding = {
      whatsappJoined: !!row.whatsapp_joined_at,
      meownualAcknowledged: !!row.meownual_acknowledged_at,
      bikeRentalInterest: row.bike_rental_interest,
    };

    // Collect outstanding items
    const outstandingItems: string[] = [];
    for (const gate of [
      gateResults.active,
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
    if (!onboarding.meownualAcknowledged) outstandingItems.push("Read camp manual");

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
