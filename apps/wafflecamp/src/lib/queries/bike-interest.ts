import type { SupabaseClient } from "@supabase/supabase-js";

import { hasHtmlContent } from "@/lib/documents/contract-html";
import { logError } from "@/lib/errors/logger";

export const BIKE_TYPES = ["ebike", "pedal"] as const;
export type BikeType = (typeof BIKE_TYPES)[number];

export interface BikeInterestRow {
  user_id: string;
  wants_bike_rental: boolean | null;
  // Free-form text at the DB layer; BIKE_TYPES is only enforced on writes via Zod.
  // Legacy or unexpected values surface here as-is — admin counts must treat
  // anything outside BIKE_TYPES as "other / uncounted" rather than crashing.
  bike_type_preference: string | null;
  arrival_date: string | null;
  attendance_response: string | null;
  transport_mode: string | null;
  shelter_wizard_done: boolean | null;
  // Mirrors the member layout's bypass — a confirmed shelter assignment for
  // the current camp year lets a member skip the shelter wizard, so the
  // nudge eligibility predicate must accept that path too.
  has_confirmed_shelter: boolean;
  // Mirrors the member layout's DocumentSigningGate — when a member has any
  // unsigned required documents the survey page and modal are both blocked,
  // so the nudge predicate must exclude these users to avoid emailing them.
  has_unsigned_documents: boolean;
  profiles: {
    name: string | null;
    email: string | null;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
    dietary_restrictions: string[] | null;
    tshirt_size: string | null;
    onboarding_password_done: boolean | null;
  } | null;
}

/** Fetch a member's bike-interest fields for the given camp year. Returns null if no row exists. */
export async function getCurrentYearBikeInterest(
  supabase: SupabaseClient,
  userId: string,
  year: number,
): Promise<{ wants_bike_rental: boolean | null; bike_type_preference: string | null } | null> {
  const { data, error } = await supabase
    .from("member_camp_years")
    .select("wants_bike_rental, bike_type_preference")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();

  if (error) {
    logError(new Error(error.message), {
      action: "getCurrentYearBikeInterest",
      userId,
      extra: { year, code: (error as { code?: string }).code },
    });
    throw new Error("Failed to load bike interest");
  }
  return data ?? null;
}

/**
 * List member_camp_years rows for a given camp year with profile join, for admin display.
 * Excludes members who explicitly declined the camp (`attendance_response = 'not_attending'`)
 * but keeps everyone else (attending, interested, undecided, null) since RSVPs trickle in.
 */
export async function listBikeInterestForYear(supabase: SupabaseClient, year: number): Promise<BikeInterestRow[]> {
  const { data, error } = await supabase
    .from("member_camp_years")
    .select(`
      user_id,
      wants_bike_rental,
      bike_type_preference,
      arrival_date,
      attendance_response,
      transport_mode,
      shelter_wizard_done,
      profiles!member_camp_years_user_id_fkey(
        name,
        email,
        first_name,
        last_name,
        phone,
        emergency_contact_name,
        emergency_contact_phone,
        dietary_restrictions,
        tshirt_size,
        onboarding_password_done
      )
    `)
    .eq("year", year)
    .or("attendance_response.is.null,attendance_response.neq.not_attending")
    .returns<Omit<BikeInterestRow, "has_confirmed_shelter" | "has_unsigned_documents">[]>();

  if (error) {
    logError(new Error(error.message), {
      action: "listBikeInterestForYear",
      extra: { year, code: (error as { code?: string }).code },
    });
    throw new Error("Failed to load bike interest");
  }
  const [confirmed, signed] = await Promise.all([
    loadConfirmedShelterUserIds(supabase, year),
    loadFullySignedUserIds(supabase, year),
  ]);
  return (data ?? []).map((r) => ({
    ...r,
    has_confirmed_shelter: confirmed.has(r.user_id),
    // When no required docs exist for the year nobody can be missing one.
    // Otherwise, anyone not in the fully-signed set has at least one unsigned.
    has_unsigned_documents: signed.hasRequiredDocs && !signed.fullySigned.has(r.user_id),
  }));
}

/**
 * Set of user_ids with a confirmed shelter assignment for the given camp year.
 *
 * Throws on db error so callers surface the failure rather than silently
 * undercounting nudge eligibility — the section UI and nudge action both
 * derive counts from this set, and a silent empty result would let those
 * numbers drift out of sync with reality.
 */
export async function loadConfirmedShelterUserIds(
  supabase: SupabaseClient,
  year: number,
  action = "listBikeInterestForYear.shelterAssignments",
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("shelter_assignments")
    .select("user_id, shelter:shelters!inner(year)")
    .eq("status", "confirmed")
    .eq("shelter.year", year)
    .returns<{ user_id: string }[]>();
  if (error) {
    logError(new Error(error.message), {
      action,
      extra: { year, code: (error as { code?: string }).code },
    });
    throw new Error("Failed to load confirmed shelter assignments");
  }
  return new Set((data ?? []).map((r) => r.user_id));
}

/**
 * Set of user_ids who have signed **every** active required document for the
 * given camp year. Callers invert this to detect users with unsigned docs —
 * absence from this set means a user is missing at least one signature (or
 * has signed none at all, since those users never appear in the signatures
 * table for this year's required docs).
 *
 * The member layout's `DocumentSigningGate` blocks the bike-interest survey
 * page and modal for users with unsigned required docs, so the admin nudge
 * predicate must exclude them — otherwise email links land them on the
 * doc-signing gate instead of the survey.
 *
 * Throws on db error so callers surface the failure rather than silently
 * including ineligible users in the nudge batch.
 */
export async function loadFullySignedUserIds(
  supabase: SupabaseClient,
  year: number,
  action = "listBikeInterestForYear.fullySignedDocuments",
): Promise<{ fullySigned: Set<string>; hasRequiredDocs: boolean }> {
  const { data: requiredDocs, error: docsError } = await supabase
    .from("documents")
    .select("id, html_content, file_path, external_url")
    .eq("year", year)
    .eq("is_active", true)
    .eq("document_type", "required")
    .returns<{ id: string; html_content: string | null; file_path: string | null; external_url: string | null }[]>();
  if (docsError) {
    logError(new Error(docsError.message), {
      action,
      extra: { year, code: (docsError as { code?: string }).code },
    });
    throw new Error("Failed to load required documents");
  }
  const allRequiredDocs = requiredDocs ?? [];
  // Mirror the member layout's broken-doc filter (see `loadContractSectionsForDocuments`
  // in `src/lib/documents/section-loader.ts`): docs that have no inline html, no file,
  // and no external URL depend entirely on `contract_sections`. If they have zero
  // sections they're "broken" and the gate filters them out — we must do the same
  // here, otherwise a member with one broken required doc passes the gate but gets
  // excluded from the fully-signed set, leading to under-counts and skipped nudges.
  const sectionDependentDocIds = allRequiredDocs
    .filter((d) => !hasHtmlContent(d) && !d.file_path && !d.external_url)
    .map((d) => d.id);
  const brokenDocIds = new Set<string>();
  if (sectionDependentDocIds.length > 0) {
    const { data: sectionRows, error: sectionsError } = await supabase
      .from("contract_sections")
      .select("document_id")
      .in("document_id", sectionDependentDocIds)
      .returns<{ document_id: string }[]>();
    if (sectionsError) {
      logError(new Error(sectionsError.message), {
        action,
        extra: { year, code: (sectionsError as { code?: string }).code },
      });
      throw new Error("Failed to load contract sections");
    }
    const docsWithSections = new Set((sectionRows ?? []).map((s) => s.document_id));
    for (const id of sectionDependentDocIds) {
      if (!docsWithSections.has(id)) brokenDocIds.add(id);
    }
  }
  const requiredDocIds = allRequiredDocs.filter((d) => !brokenDocIds.has(d.id)).map((d) => d.id);
  // No required docs for the year → nobody is "missing" any, so every user is
  // trivially fully-signed. Callers should not exclude any user in this case.
  if (requiredDocIds.length === 0) return { fullySigned: new Set(), hasRequiredDocs: false };

  const { data: signatures, error: sigError } = await supabase
    .from("document_signatures")
    .select("user_id, document_id")
    .in("document_id", requiredDocIds)
    .returns<{ user_id: string; document_id: string }[]>();
  if (sigError) {
    logError(new Error(sigError.message), {
      action,
      extra: { year, code: (sigError as { code?: string }).code },
    });
    throw new Error("Failed to load document signatures");
  }

  // Tally signed required-doc counts per user; anyone whose signed count
  // equals the required-doc count has every required document signed.
  const signedByUser = new Map<string, Set<string>>();
  for (const sig of signatures ?? []) {
    const set = signedByUser.get(sig.user_id) ?? new Set<string>();
    set.add(sig.document_id);
    signedByUser.set(sig.user_id, set);
  }
  const fullySigned = new Set<string>();
  for (const [userId, signedDocs] of signedByUser.entries()) {
    if (signedDocs.size >= requiredDocIds.length) fullySigned.add(userId);
  }
  return { fullySigned, hasRequiredDocs: true };
}
