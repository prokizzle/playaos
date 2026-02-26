import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { identify } from "./server";

/**
 * Fetch a user's full profile, dues status, and shelter from the DB,
 * then call identify() which fans out to all analytics destinations.
 *
 * Fire-and-forget (void return). Use identifyFromDbAsync() if you need to await.
 */
export function identifyFromDb(userId: string) {
  identifyFromDbAsync(userId).catch((e) => {
    logError(e, { action: "identifyFromDb", extra: { userId } });
  });
}

/**
 * Awaitable version — used by bulk sync (syncAllContacts).
 */
export async function identifyFromDbAsync(userId: string): Promise<void> {
  const supabase = await createServiceClient();
  const currentYear = new Date().getFullYear();

  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "email, first_name, last_name, name, status, role, home_city, playa_name, phone, created_at, year_joined, email_marketing_opt_in, selected_dues_tier, referral_code",
    )
    .eq("id", userId)
    .single();

  if (!profile) {
    logError(new Error(`identifyFromDb: profile not found for ${userId}`), {
      action: "identifyFromDb",
    });
    return;
  }

  // Run independent queries in parallel for lower latency
  const [campYearResult, yearsResult, duesResult, shelterResult, rsvpResult, requiredDocsResult, signedDocsResult] =
    await Promise.all([
      supabase
        .from("member_camp_years")
	        .select("ticket_status, is_build_week, attendance_response")
        .eq("user_id", userId)
        .eq("year", currentYear)
        .maybeSingle(),
      supabase.from("member_camp_years").select("year").eq("user_id", userId).order("year"),
      supabase
        .from("member_dues_status")
        .select("has_paid_base_dues, has_paid_rv_dues, owns_rv_shelter")
        .eq("user_id", userId)
        .single(),
      supabase
        .from("shelters")
        .select("shelter_type")
        .eq("owner_user_id", userId)
        .eq("year", currentYear)
        .limit(1)
        .single(),
      // Supabase PostgREST supports dot-notation for joined table filters,
      // but the TS client types don't model it — `as never` is required.
      supabase
        .from("summer_camp_rsvps")
        .select("id, event:summer_camp_events!inner(year)")
        .eq("user_id", userId)
        .eq("status", "confirmed")
        .eq("event.year" as never, currentYear)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("documents")
        .select("id")
        .eq("requires_esignature", true)
        .eq("is_active", true)
        .eq("year", currentYear),
      supabase.from("document_signatures").select("document_id").eq("user_id", userId),
    ]);

  // Log query errors — don't bail, since partial data is better than no sync
  // PGRST116 = "no rows found" which is expected for optional relations
  if (campYearResult.error && campYearResult.error.code !== "PGRST116") {
    logError(campYearResult.error, { action: "identifyFromDb.campYear", extra: { userId } });
  }
  if (yearsResult.error) {
    logError(yearsResult.error, { action: "identifyFromDb.yearsAttended", extra: { userId } });
  }
  if (duesResult.error && duesResult.error.code !== "PGRST116") {
    logError(duesResult.error, { action: "identifyFromDb.duesStatus", extra: { userId } });
  }
  if (shelterResult.error && shelterResult.error.code !== "PGRST116") {
    logError(shelterResult.error, { action: "identifyFromDb.shelter", extra: { userId } });
  }
  if (rsvpResult.error) {
    logError(rsvpResult.error, { action: "identifyFromDb.summerCampRsvp", extra: { userId } });
  }
  if (requiredDocsResult.error) {
    logError(requiredDocsResult.error, { action: "identifyFromDb.requiredDocs", extra: { userId } });
  }
  if (signedDocsResult.error) {
    logError(signedDocsResult.error, { action: "identifyFromDb.signedDocs", extra: { userId } });
  }

  const campYear = campYearResult.data;
  const yearsAttended = yearsResult.data?.map((r: { year: number }) => r.year) ?? [];
  const duesStatus = duesResult.data;
  const shelter = shelterResult.data;
  const summerCampRsvp = rsvpResult.data;
  const requiredDocs = requiredDocsResult.data;
  const signedDocs = signedDocsResult.data;

  const signedIds = new Set(signedDocs?.map((s) => s.document_id) ?? []);
  const hasUnsigned = (requiredDocs ?? []).some((d) => !signedIds.has(d.id));

	  const traits: Record<string, unknown> = {
    email: profile.email,
    firstName: profile.first_name ?? "",
    lastName: profile.last_name ?? "",
    name: profile.name,
    role: profile.role ?? "member",
	    status: profile.status ?? "unknown",
	    isAttendingThisYear: campYear?.attendance_response === "attending",
    homeCity: profile.home_city,
    playaName: profile.playa_name,
    phone: profile.phone,
    createdAt: profile.created_at,
    yearJoined: profile.year_joined,
    yearsAttended,
    emailMarketingOptIn: profile.email_marketing_opt_in,
    ticketStatus: campYear?.ticket_status ?? null,
    selectedDuesTier: profile.selected_dues_tier,
    referralCode: profile.referral_code,
    hasPaidBaseDues: duesStatus?.has_paid_base_dues === true,
    hasPaidRvDues: duesStatus?.has_paid_rv_dues === true,
    ownsRvShelter: duesStatus?.owns_rv_shelter === true,
    shelterType: shelter?.shelter_type ?? "none",
    hasLoggedIn: true,
    isBuildWeek: campYear?.is_build_week ?? false,
    attendingSummerCamp: summerCampRsvp != null,
    hasUnsignedDocuments: hasUnsigned,
  };

  identify(userId, traits);
}
