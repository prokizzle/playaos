import type { MemberBootstrap } from "@playaos/api-client";
import type { SupabaseClient } from "@supabase/supabase-js";

import { hasHtmlContent } from "@/lib/documents/contract-html";
import { renderContractHtml } from "@/lib/documents/contract-template";
import { loadContractSectionsForDocuments } from "@/lib/documents/section-loader";
import type { AttendanceResponse } from "@/lib/queries/camp-years";
import type { Database } from "@/types/database";

export interface MemberProfile {
  name: string | null;
  email: string;
  role: string | null;
  is_developer?: boolean | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  dietary_restrictions?: string[] | null;
  tshirt_size?: string | null;
  profile_photo_path?: string | null;
  onboarding_password_done?: boolean | null;
}

export interface MemberCampYear {
  transport_mode?: string | null;
  attendance_response?: AttendanceResponse | null;
  shelter_wizard_done?: boolean | null;
}

export interface UnsignedDocument {
  id: string;
  name: string;
  description: string | null;
  html_content?: string | null;
  file_path?: string | null;
  external_url?: string | null;
}

export interface MemberContextErrors {
  profile: unknown | null;
  campYear: unknown | null;
  shelterIds: unknown | null;
  shelterAssignment: unknown | null;
}

export interface MemberContext {
  /** Authoritative API snapshot; absent on the legacy backend. */
  onboarding?: MemberBootstrap;
  profile: MemberProfile | null;
  campYear: MemberCampYear | null;
  shelterAssignmentData: { id: string } | null;
  unsignedDocs: UnsignedDocument[];
  /** Count of required docs the section-loader couldn't render, filtered out so they don't block the gate. The loader has already logged each to Sentry. */
  brokenDocCount: number;
  /** Captured errors from non-blocking queries — caller logs them with action context. */
  errors: MemberContextErrors;
}

/**
 * Loads everything `MemberLayout` needs to decide what to render.
 *
 * Three error-handling regimes:
 *   - **Non-blocking failures** (profile/campYear/shelter queries) are captured in
 *     `errors` so the caller can `logError` them while still rendering the page.
 *   - **Blocking failures** (required-docs / signatures fetches) `throw` because
 *     the gate cannot render correctly without them.
 *   - **Section-loader failures** are handled inside `loadContractSectionsForDocuments`
 *     via `allowMissingSections: true`; broken docs are filtered out and surfaced
 *     via `brokenDocCount`. (Loader still logs each broken doc to Sentry so admins
 *     can fix the data.)
 *
 * The conditional document fetch (skipped for applicants, unanswered-attendance, and
 * not-attending members) lives here rather than in the layout because it's a
 * data-fetching decision driven by data this loader already has.
 */
export async function loadMemberContext(
  supabase: SupabaseClient<Database>,
  userId: string,
  currentYear: number,
): Promise<MemberContext> {
  const [profileResult, campYearResult, currentYearShelterIdsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "name, email, role, is_developer, first_name, last_name, phone, emergency_contact_name, emergency_contact_phone, dietary_restrictions, tshirt_size, profile_photo_path, onboarding_password_done",
      )
      .eq("id", userId)
      .single(),
    supabase
      .from("member_camp_years")
      .select("transport_mode, attendance_response, shelter_wizard_done")
      .eq("user_id", userId)
      .eq("year", currentYear)
      .maybeSingle(),
    supabase.from("shelters").select("id").eq("year", currentYear),
  ]);

  const errors: MemberContextErrors = {
    profile: profileResult.error,
    campYear: campYearResult.error,
    shelterIds: currentYearShelterIdsResult.error,
    shelterAssignment: null,
  };

  const profile = profileResult.data as MemberProfile | null;
  const campYear = campYearResult.data as MemberCampYear | null;

  // Confirmed shelter assignment for the current year (separate query to keep the join shallow).
  const currentYearShelterIds = (currentYearShelterIdsResult.data ?? []).map((s) => s.id);
  let shelterAssignmentData: { id: string } | null = null;
  if (currentYearShelterIds.length > 0) {
    const { data, error } = await supabase
      .from("shelter_assignments")
      .select("id")
      .eq("user_id", userId)
      .eq("status", "confirmed")
      .in("shelter_id", currentYearShelterIds)
      .order("created_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    errors.shelterAssignment = error;
    shelterAssignmentData = data ?? null;
  }

  // Documents: only fetched when the layout will actually render them.
  // Applicants are still in the application flow; anyone who hasn't explicitly
  // confirmed "attending" sees the AttendanceGate takeover (null/undecided/
  // not_attending → no downstream content rendered, so don't fetch docs).
  const hasConfirmedAttending = campYear?.attendance_response === "attending";
  const shouldFetchDocs = hasConfirmedAttending && profile?.role !== "applicant";

  let unsignedDocs: UnsignedDocument[] = [];
  let brokenDocCount = 0;
  if (shouldFetchDocs) {
    ({ unsignedDocs, brokenDocCount } = await loadUnsignedDocuments(supabase, userId, currentYear));
  }

  return {
    profile,
    campYear,
    shelterAssignmentData,
    unsignedDocs,
    brokenDocCount,
    errors,
  };
}

interface UnsignedDocsResult {
  unsignedDocs: UnsignedDocument[];
  brokenDocCount: number;
}

/**
 * Throws on requiredDocs/signatures failures — those are gate-blocking conditions
 * the layout can't recover from, so we want a thrown error to hit the error boundary
 * rather than silently routing the member into the wrong state.
 */
async function loadUnsignedDocuments(
  supabase: SupabaseClient<Database>,
  userId: string,
  year: number,
): Promise<UnsignedDocsResult> {
  const [{ data: requiredDocs, error: requiredDocsError }, { data: signatures, error: signaturesError }] =
    await Promise.all([
      supabase
        .from("documents")
        .select("id, name, description, html_content, file_path, external_url")
        .eq("year", year)
        .eq("is_active", true)
        .eq("document_type", "required"),
      supabase.from("document_signatures").select("document_id").eq("user_id", userId),
    ]);

  // Wrap with `cause` so the underlying PostgREST code/detail is preserved for
  // the error boundary and Sentry instead of being collapsed into a string.
  if (requiredDocsError) {
    throw new Error("Failed to load required documents", { cause: requiredDocsError });
  }
  if (signaturesError) {
    throw new Error("Failed to load document signatures", { cause: signaturesError });
  }

  const signedDocIds = new Set(signatures.map((s) => s.document_id));
  const unsigned = (requiredDocs ?? []).filter((d) => !signedDocIds.has(d.id));
  if (unsigned.length === 0) {
    return { unsignedDocs: [], brokenDocCount: 0 };
  }

  const { sectionsByDoc, template, missingSectionDocs } = await loadContractSectionsForDocuments(supabase, unsigned, {
    userId,
    actionPrefix: "MemberLayout",
    allowMissingSections: true,
  });
  const brokenDocIds = new Set(missingSectionDocs.map((d) => d.id));

  const unsignedDocs: UnsignedDocument[] = unsigned
    .filter((d) => !brokenDocIds.has(d.id))
    .map((d) => {
      const sections = sectionsByDoc.get(d.id);
      const renderedHtml =
        !hasHtmlContent(d) && sections && sections.length > 0
          ? renderContractHtml({
              template,
              documentName: d.name,
              sections: sections.map((s, i) => ({ id: `${d.id}-${i}`, ...s })),
            })
          : d.html_content;

      return {
        id: d.id,
        name: d.name,
        description: d.description,
        html_content: renderedHtml,
        file_path: d.file_path,
        external_url: d.external_url,
      };
    });

  return { unsignedDocs, brokenDocCount: brokenDocIds.size };
}
