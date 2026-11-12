import { dbAdmin } from "@playa-os/db/client";
import { annualDuesLinesFor, duesPaidFlagColumns, soleMappedEventSql } from "@playa-os/db/queries";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { sql } from "drizzle-orm";

import { isAdminRole } from "../contracts/profile-role";
import { eventRequiredDocumentSql } from "../documents/member-document-scope";
import {
  type EventRequirementCompletion,
  isEventCampLogisticsEnabled,
  isEventKitchenEnabled,
  listEventRequirementCompletions,
  listProfilesWithPriorAttendance,
  listRequiredEventRequirements,
  loadEventCapabilityContext,
  loadEventComparisonYear,
  type MemberEventRequirement,
  resolveMemberEventRequirements,
} from "../members/event-requirement-status";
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
  /**
   * Event readiness only: applicable required event requirements (first-timer and
   * completion-version rules applied). Always empty for annual readiness.
   */
  eventRequirements: MemberEventRequirement[];
  /**
   * Event readiness only: the portal's shelter wizard still blocks this member (camp logistics on,
   * confirmed attendee, wizard unfinished, no confirmed shelter for the event). Always false for
   * annual readiness, whose shelter step stays in the shelter gate.
   */
  shelterSetupPending: boolean;
  outstandingItems: string[];
}

/** Event-level facts that are not per-row columns of the readiness query. */
interface EventReadinessContext {
  campLogisticsEnabled: boolean;
  kitchenEnabled: boolean;
  eventRequirementsFor: (row: ReadinessRow) => MemberEventRequirement[];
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
  transport_mode: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  /** Comma-joined admin_teams names for the year/event being checked (PLA-1127). */
  admin_title: string | null;
  /** Event readiness only: false when the event has no admin teams to assign to. */
  admin_teams_applicable?: boolean;
  /** Event readiness only: false when the event charges no dues to this member. */
  dues_applicable?: boolean;
  /** Event readiness only: false when the event has no published waiver to sign. */
  waiver_applicable?: boolean;
  /** Event readiness only: the member's attendance answer for the event. */
  attendance_response?: string | null;
  /** Event readiness only: the member's event participation status. */
  participation_status?: string;
  /** Event readiness only: the member finished the shelter wizard for this event. */
  shelter_wizard_done?: boolean | null;
  /** Event readiness only: the member holds a confirmed shelter assignment for this event. */
  has_confirmed_event_shelter?: boolean;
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

/**
 * Fetch annual readiness data for all active/approved members of `year` in bulk.
 * Single JOIN query replaces 8 sequential Supabase calls.
 *
 * Caller must pass `orgId` from `requireAdminContext()` so this stays a
 * pure query helper without auth side effects, and the annual year it resolved
 * (ADR-132, playa-0i3qp.11.4.8): no active-year or clock default remains here.
 */
export async function fetchAllMemberReadiness(orgId: string, year: number): Promise<MemberReadiness[]> {
  const rows = await dbAdmin.execute<ReadinessRow>(sql`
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
        -- The member's own signature, or an embed signature on their application (playa-0i3qp.11.49).
        WHERE (
            dsig.user_id = p.id
            OR (
              dsig.user_id IS NULL
              AND dsig.application_id IN (
                SELECT a.id FROM applications a WHERE a.org_id = ${orgId} AND a.user_id = p.id
              )
            )
          )
          AND dsig.org_id = ${orgId}
          AND doc.org_id = ${orgId}
          AND doc.year = ${year}
          AND doc.event_id IS NULL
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
    LEFT JOIN LATERAL (
      -- The requested year's paid flags (playa-0i3qp.11.5.8). member_dues_status only exposes the
      -- active camp year, so joining it for another year matched no one and showed paid members as
      -- owing. The lines are shared with getAnnualMemberDuesStatus.
      SELECT ${duesPaidFlagColumns}
      ${annualDuesLinesFor(year)}
    ) ds ON true
    LEFT JOIN LATERAL (
      -- Comma-joined admin_teams names for this profile in the year's annual teams (PLA-1127
      -- — replaces the old free-text profiles.admin_title). An event's teams stay out (ADR-132).
      SELECT string_agg(t.name, ', ' ORDER BY t.name) AS admin_title
      FROM admin_team_members atm
      JOIN admin_teams t ON t.id = atm.team_id AND t.org_id = ${orgId}
      WHERE atm.user_id = p.id AND atm.org_id = ${orgId} AND t.year = ${year} AND t.event_id IS NULL
    ) at ON true
    LEFT JOIN LATERAL (
      SELECT s.owner_user_id, s.rv_length_ft, s.rv_amperage
      FROM shelters s
      WHERE (s.owner_user_id = p.id OR s.rv_dues_payer_user_id = p.id)
        AND s.shelter_type IN ('rv', 'trailer')
        AND s.year = ${year}
        AND s.event_id IS NULL
        AND s.org_id = ${orgId}
      -- An owned RV wins over one the member only pays for, as in the single-member gate
      -- (server.ts), so the shelter gate sees the RV they own (playa-0i3qp.11.120).
      ORDER BY (s.owner_user_id = p.id) DESC NULLS LAST, s.id
      LIMIT 1
    ) rv ON true
    LEFT JOIN interviewers i ON i.user_id = p.id AND i.is_active = true AND i.org_id = ${orgId}
    LEFT JOIN admin_google_tokens gt ON gt.user_id = p.id AND gt.org_id = ${orgId}
    WHERE p.status IN ('active', 'approved')
      AND p.role IN ('member', 'admin', 'super_admin')
      AND p.org_id = ${orgId}
    ORDER BY p.name
  `);

  return [...rows].map((row) => toMemberReadiness(row));
}

/**
 * Event-scoped sibling of {@link fetchAllMemberReadiness} for one org-owned event
 * (playa-0i3qp.11.4.4). The population is the event's member-visible participants who have not
 * answered not_attending; logistics, dues, waiver and RV shelter facts come from event-keyed rows.
 * Every join is scoped by org and event. No year is selected here.
 *
 * Admin teams have no event linkage yet, so the admin title resolves only through the explicit
 * legacy camp-year provenance of this event (ADR-128); other events report no admin title.
 */
export async function fetchEventMemberReadiness(orgId: string, eventId: string): Promise<MemberReadiness[]> {
  const visibleStatuses = sql.join(
    MEMBER_VISIBLE_PARTICIPATION_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  );
  // The member gate's document rule (memberRequiredDocumentScope): the event's documents, plus the
  // event-less ones of its camp year (legacy mapping, else start year) for an applicant to the event.
  const campYear = sql`coalesce(
    (select ylcy.source_year from legacy_camp_year_details ylcy where ylcy.org_id = ${orgId} and ylcy.event_id = ${eventId}),
    (select extract(year from yev.start_date)::int from events yev where yev.org_id = ${orgId} and yev.id = ${eventId})
  )`;
  const requiredDocument = (alias: string) =>
    eventRequiredDocumentSql(
      { eventId: sql.raw(`${alias}.event_id`), year: sql.raw(`${alias}.year`) },
      { orgId, eventId, year: campYear, profileId: sql.raw("p.id") },
    );
  const rowsPromise = dbAdmin.execute<ReadinessRow>(sql`
    SELECT
      p.id,
      p.name,
      p.email,
      p.role,
      p.status,
      p.phone,
      p.emergency_contact_name,
      p.emergency_contact_phone,
      -- The event answer wins; the shared profile answer is the fallback until the member answers here.
      COALESCE(ep.dietary_restrictions, p.dietary_restrictions) AS dietary_restrictions,
      p.tshirt_size,
      cpd.transport_mode,
      cpd.shelter_wizard_done,
      EXISTS (
        SELECT 1 FROM shelter_assignments esa
        JOIN shelters esh
          ON esh.org_id = esa.org_id AND esh.event_id = esa.event_id AND esh.id = esa.shelter_id
        WHERE esa.org_id = ${orgId}
          AND esa.event_id = ${eventId}
          AND esa.user_id = p.id
          AND esa.status = 'confirmed'
      ) AS has_confirmed_event_shelter,
      ep.arrival_date,
      ep.departure_date,
      ep.status AS participation_status,
      ep.attendance_response,
      at.admin_title,
      EXISTS (
        SELECT 1 FROM admin_teams et
        WHERE et.org_id = ${orgId}
          AND (
            et.event_id = ${eventId}
            -- Legacy year-keyed teams count only for the year's sole camp-year mapping (playa-0i3qp.11.101).
            OR (et.event_id IS NULL AND ${soleMappedEventSql(orgId, eventId, sql`et.year`)})
          )
      ) AS admin_teams_applicable,
      p.whatsapp_joined_at,
      p.meownual_acknowledged_at,
      p.bike_rental_interest,
      COALESCE(ds.has_paid_base_dues, false) AS has_paid_base_dues,
      COALESCE(ds.has_paid_rv_dues, false) AS has_paid_rv_dues,
      EXISTS (
        SELECT 1 FROM document_signatures dsig
        JOIN documents doc ON doc.id = dsig.document_id AND doc.org_id = dsig.org_id
        -- The member's own signature, or an embed signature on their application, as
        -- memberOwnsSignature reads it (playa-0i3qp.11.49).
        WHERE (
            dsig.user_id = p.id
            OR (
              dsig.user_id IS NULL
              AND dsig.application_id IN (
                SELECT a.id FROM applications a WHERE a.org_id = ${orgId} AND a.user_id = p.id
              )
            )
          )
          AND dsig.org_id = ${orgId}
          -- The signature itself must be for this event, matching the portal document gate. A
          -- reusable (NULL-event) document counts only through a signature carrying this event;
          -- a legacy year-scoped or eventless signature never satisfies a new event.
          AND dsig.event_id = ${eventId}
          AND doc.org_id = ${orgId}
          AND ${requiredDocument("doc")}
          AND doc.is_active = true
          AND doc.published_at IS NOT NULL
          AND (
            doc.document_type = 'waiver'
            OR (doc.document_type = 'required' AND doc.name ILIKE '%waiver%')
          )
      ) AS has_signed_waiver,
      -- Base dues apply from the member's own base assignment when they have one: only a payable
      -- (above $0) assigned tier counts, so a member on a free tier is never asked to pay even when
      -- the event also offers paid tiers. A member with no base assignment falls back to the
      -- catalogue: the event offers a payable base tier (active, non-RV, as the pay-dues page lists
      -- them, and above $0). RV add-ons, inactive tiers and free tiers do not count.
      CASE
        WHEN EXISTS (
          SELECT 1 FROM fee_assignments bfa
          WHERE bfa.org_id = ${orgId}
            AND bfa.event_id = ${eventId}
            AND bfa.user_id = p.id
            AND COALESCE(bfa.fee_type, 'base') = 'base'
        )
        THEN EXISTS (
          SELECT 1 FROM fee_assignments efa
          JOIN fee_tiers aft ON aft.org_id = efa.org_id AND aft.id = efa.fee_tier_id
          WHERE efa.org_id = ${orgId}
            AND efa.event_id = ${eventId}
            AND efa.user_id = p.id
            AND COALESCE(efa.fee_type, 'base') = 'base'
            AND aft.amount > 0
        )
        ELSE EXISTS (
          SELECT 1 FROM fee_tiers eft
          WHERE eft.org_id = ${orgId}
            AND eft.event_id = ${eventId}
            AND eft.is_active = true
            AND NOT starts_with(eft.name, 'rv_')
            AND eft.amount > 0
        )
      END AS dues_applicable,
      -- A waiver applies only when the member has a published waiver to sign for this event: the
      -- event's own, or its camp year's reusable one for an applicant (playa-0i3qp.11.101).
      EXISTS (
        SELECT 1 FROM documents wdoc
        WHERE wdoc.org_id = ${orgId}
          AND ${requiredDocument("wdoc")}
          AND wdoc.is_active = true
          AND wdoc.published_at IS NOT NULL
          AND (
            wdoc.document_type = 'waiver'
            OR (wdoc.document_type = 'required' AND wdoc.name ILIKE '%waiver%')
          )
      ) AS waiver_applicable,
      rv.rv_length_ft,
      rv.rv_amperage,
      COALESCE(rv.owner_user_id = p.id, false) AS owns_rv_shelter,
      i.scheduling_type,
      i.external_scheduling_url,
      (gt.user_id IS NOT NULL) AS has_google_token
    FROM event_participations ep
    JOIN profiles p ON p.id = ep.profile_id AND p.org_id = ${orgId}
    LEFT JOIN camp_participation_details cpd
      ON cpd.org_id = ${orgId} AND cpd.event_id = ${eventId} AND cpd.participation_id = ep.id
    LEFT JOIN event_member_dues_status ds
      ON ds.org_id = ${orgId} AND ds.event_id = ${eventId} AND ds.user_id = p.id
    LEFT JOIN LATERAL (
      SELECT string_agg(t.name, ', ' ORDER BY t.name) AS admin_title
      FROM admin_team_members atm
      JOIN admin_teams t ON t.id = atm.team_id AND t.org_id = ${orgId}
      WHERE atm.user_id = p.id
        AND atm.org_id = ${orgId}
        AND (
          t.event_id = ${eventId}
          -- Legacy year-keyed teams count only when this event is the year's sole camp-year mapping
          -- (ADR-128 provenance, playa-0i3qp.11.101): two events mapped to one year read neither.
          OR (t.event_id IS NULL AND ${soleMappedEventSql(orgId, eventId, sql`t.year`)})
        )
    ) at ON true
    LEFT JOIN LATERAL (
      SELECT s.owner_user_id, s.rv_length_ft, s.rv_amperage
      FROM shelters s
      WHERE (s.owner_user_id = p.id OR s.rv_dues_payer_user_id = p.id)
        AND s.shelter_type IN ('rv', 'trailer')
        AND s.event_id = ${eventId}
        AND s.org_id = ${orgId}
      -- An owned RV wins over one the member only pays for, as in the single-member gate
      -- (server.ts), so the shelter gate sees the RV they own (playa-0i3qp.11.120).
      ORDER BY (s.owner_user_id = p.id) DESC NULLS LAST, s.id
      LIMIT 1
    ) rv ON true
    LEFT JOIN interviewers i ON i.user_id = p.id AND i.is_active = true AND i.org_id = ${orgId}
    LEFT JOIN admin_google_tokens gt ON gt.user_id = p.id AND gt.org_id = ${orgId}
    WHERE ep.org_id = ${orgId}
      AND ep.event_id = ${eventId}
      AND ep.status IN (${visibleStatuses})
      AND ep.attendance_response IS DISTINCT FROM 'not_attending'
      AND p.status IN ('active', 'approved')
      AND p.role IN ('member', 'admin', 'super_admin')
    ORDER BY p.name
  `);

  const [rows, capability, requirements, completions] = await Promise.all([
    rowsPromise,
    loadEventCapabilityContext(orgId, eventId),
    listRequiredEventRequirements(orgId, eventId),
    listEventRequirementCompletions(orgId, eventId),
  ]);
  // Prior attendance only matters for first-timer-only requirements.
  const priorAttendees = requirements.some((requirement) => requirement.firstTimerOnly)
    ? await listProfilesWithPriorAttendance({
        orgId,
        startDate: capability.event?.startDate,
        comparisonYear: await loadEventComparisonYear(orgId, eventId, capability.event?.startDate),
      })
    : new Set<string>();

  const completionsByProfile = new Map<string, EventRequirementCompletion[]>();
  for (const completion of completions) {
    completionsByProfile.set(completion.profileId, [
      ...(completionsByProfile.get(completion.profileId) ?? []),
      completion,
    ]);
  }

  const context: EventReadinessContext = {
    campLogisticsEnabled: isEventCampLogisticsEnabled(capability),
    kitchenEnabled: isEventKitchenEnabled(capability),
    // The portal requirements gate shows only for confirmed participations that answered attending;
    // mirror it so reminders never point at a gate the member cannot see.
    eventRequirementsFor: (row) =>
      row.participation_status === "confirmed" && row.attendance_response === "attending"
        ? resolveMemberEventRequirements(
            requirements,
            completionsByProfile.get(row.id) ?? [],
            priorAttendees.has(row.id),
          )
        : [],
  };

  return [...rows].map((row) => toMemberReadiness(row, context));
}

function toMemberReadiness(row: ReadinessRow, event?: EventReadinessContext): MemberReadiness {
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
    duesApplicable: row.dues_applicable !== false,
    waiverApplicable: row.waiver_applicable !== false,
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
    dietaryApplicable: event ? event.kitchenEnabled : true,
    tshirtSize: row.tshirt_size,
    // Shirts ship with camp logistics (same rule as transport).
    tshirtSizeApplicable: event ? event.campLogisticsEnabled : true,
    transportMode: row.transport_mode,
    // Transport is camp logistics: an event without them never asks for it. Annual stays unchanged.
    transportModeApplicable: event ? event.campLogisticsEnabled : true,
    // The portal shows arrival/departure fields only with camp logistics, so only then require them.
    attendanceDatesApplicable: event ? event.campLogisticsEnabled : true,
    isAdmin,
    adminTitle: row.admin_title,
    adminTeamsApplicable: row.admin_teams_applicable !== false,
    hasInterviewerSetup,
  };

  const gateResults = checkAllGates(input);
  const eventRequirements = event ? event.eventRequirementsFor(row) : [];
  const shelterSetupPending = event ? isShelterSetupPending(row, event) : false;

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
  for (const requirement of eventRequirements) {
    if (!requirement.completed) outstandingItems.push(requirement.title);
  }
  if (shelterSetupPending) outstandingItems.push(SHELTER_SETUP_LABEL);
  if (!onboarding.whatsappJoined) outstandingItems.push("Join WhatsApp");
  if (!onboarding.meownualAcknowledged) outstandingItems.push("Read camp manual");

  return {
    id: row.id,
    name: row.name || "Unknown",
    email: row.email || "",
    role: row.role || "member",
    status: row.status || "active",
    readinessPercent: combinedReadiness(gateResults, eventRequirements, shelterSetupPending),
    gateResults,
    onboarding,
    eventRequirements,
    shelterSetupPending,
    outstandingItems,
  };
}

export const SHELTER_SETUP_LABEL = "Complete shelter setup";

/**
 * Mirrors the portal's event shelter-wizard gate (apps/portal member layout): it blocks confirmed
 * attendees of a camp-logistics event until they finish the wizard or hold a confirmed shelter
 * assignment for that event. The shelter gate only checks RV fees and dimensions, so without this
 * a blocked member could read 100% ready and get no reminder.
 */
function isShelterSetupPending(row: ReadinessRow, event: EventReadinessContext): boolean {
  return (
    event.campLogisticsEnabled &&
    row.participation_status === "confirmed" &&
    row.attendance_response === "attending" &&
    row.role !== "applicant" &&
    row.shelter_wizard_done !== true &&
    row.has_confirmed_event_shelter !== true
  );
}

/** Gate readiness with event requirements counted as additional requirements. */
function combinedReadiness(
  gateResults: ReturnType<typeof checkAllGates>,
  eventRequirements: readonly MemberEventRequirement[],
  shelterSetupPending = false,
): number {
  // A pending shelter step is one more open requirement; a finished one adds nothing, so members
  // without it keep their gate-only score.
  const extraOpen = shelterSetupPending ? 1 : 0;
  if (eventRequirements.length === 0 && extraOpen === 0) return gateResults.overallReadiness;
  const gateRequirements = [
    gateResults.active,
    gateResults.profile,
    gateResults.shift,
    gateResults.shelter,
    gateResults.admin,
  ].flatMap((gate) => gate.requirements);
  const total = gateRequirements.length + eventRequirements.length + extraOpen;
  const completed =
    gateRequirements.filter((requirement) => requirement.status === "complete").length +
    eventRequirements.filter((requirement) => requirement.completed).length;
  // Reserve 100 for fully complete members: rounding a lone open item away (e.g. 199/200) would
  // drop the member from onboarding reminders while something is still unfinished.
  return completed === total ? 100 : Math.min(99, Math.round((completed / total) * 100));
}
