import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getMemberDuesStatus } from "@/lib/payments/member-dues-status";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";

const querySchema = z.object({ dateFrom: z.string().date().optional() });

/** Member briefing with explicit availability on both authenticated backends. */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiError("Invalid dashboard query", 400);
    try {
      return apiSuccess(
        await auth.domains.mobileDashboard.read(query.data.dateFrom ?? new Date().toISOString().slice(0, 10)),
      );
    } catch (error) {
      if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
      logError(error, { action: "member/dashboard" });
      return apiError("Failed to fetch dashboard data", 500);
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return apiError("Invalid dashboard query", 400);

  try {
    const year = new Date().getFullYear();
    const today = query.data.dateFrom ?? new Date().toISOString().slice(0, 10);
    const [
      profileResult,
      annualResult,
      paymentResult,
      duesResult,
      shelterResult,
      shiftsResult,
      documentsResult,
      signaturesResult,
      datesResult,
    ] = await Promise.all([
      supabase
        .from("profiles")
        .select("id,name,email,role,status,referral_code,playa_name,home_city,profile_photo_path")
        .eq("id", user.id)
        .single(),
      supabase
        .from("member_camp_years")
        .select("attendance_response")
        .eq("user_id", user.id)
        .eq("year", year)
        .maybeSingle(),
      supabase
        .from("user_payment_status")
        .select("amount_owed,amount_paid,payment_status")
        .eq("user_id", user.id)
        .maybeSingle(),
      getMemberDuesStatus(supabase, user.id),
      supabase
        .from("shelter_assignments")
        .select("shelter:shelters!inner(id,name,shelter_type,year)")
        .eq("user_id", user.id)
        .eq("shelter.year", year)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("shift_signups")
        .select(
          "id,shift:shifts!shift_signups_shift_id_fkey!inner(id,shift_date,start_time,end_time,shift_type:shift_types(name))",
        )
        .eq("user_id", user.id)
        .gte("shift.shift_date", today)
        .order("shift(shift_date)", { ascending: true })
        .limit(5),
      supabase.from("documents").select("id").eq("requires_esignature", true).eq("is_active", true).eq("year", year),
      supabase.from("document_signatures").select("document_id").eq("user_id", user.id).not("signed_at", "is", null),
      supabase
        .from("important_dates")
        .select("id,title,date,description,category")
        .eq("year", year)
        .eq("is_visible", true)
        .gte("date", today)
        .order("date", { ascending: true })
        .limit(5),
    ]);
    if (profileResult.error) throw profileResult.error;
    const profile = profileResult.data;
    if (!profile) return apiError("Profile not found", 404);

    const failedSections = new Set<string>();
    for (const [section, result] of [
      ["profile", annualResult],
      ["payment", paymentResult],
      ["payment", duesResult],
      ["shelter", shelterResult],
      ["shifts", shiftsResult],
      ["documents", documentsResult],
      ["documents", signaturesResult],
      ["dates", datesResult],
    ] as const) {
      if (result.error) {
        failedSections.add(section);
        logError(result.error, { action: `member/dashboard/${section}`, userId: user.id });
      }
    }
    const signedIds = new Set((signaturesResult.data ?? []).map((row) => row.document_id));
    const payment = paymentResult.data;
    const shelter = shelterResult.data?.shelter;
    return apiSuccess({
      year,
      failedSections: [...failedSections],
      profile: {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        role: profile.role,
        status: profile.status,
        playaName: profile.playa_name,
        homeCity: profile.home_city,
        profilePhotoUrl: profile.profile_photo_path,
        isAttendingThisYear: annualResult.data?.attendance_response === "attending",
      },
      hasPaidBaseDues: !duesResult.error && duesResult.data.has_paid_base_dues,
      payment:
        paymentResult.error || !payment
          ? null
          : {
              status: payment.payment_status,
              amountOwed: payment.amount_owed,
              amountPaid: payment.amount_paid,
              remaining:
                payment.amount_owed == null || payment.amount_paid == null
                  ? null
                  : Math.max(0, payment.amount_owed - payment.amount_paid),
            },
      shelter:
        shelterResult.error || !shelter ? null : { id: shelter.id, name: shelter.name, type: shelter.shelter_type },
      upcomingShifts: shiftsResult.error
        ? []
        : (shiftsResult.data ?? []).flatMap((row) =>
            row.shift
              ? [
                  {
                    id: row.id,
                    date: row.shift.shift_date,
                    startTime: row.shift.start_time ?? "",
                    endTime: row.shift.end_time ?? "",
                    type: row.shift.shift_type?.name,
                  },
                ]
              : [],
          ),
      unsignedDocumentsCount: failedSections.has("documents")
        ? 0
        : (documentsResult.data ?? []).filter((row) => !signedIds.has(row.id)).length,
      importantDates: datesResult.error
        ? []
        : (datesResult.data ?? []).map((row) => ({
            id: row.id,
            title: row.title,
            date: row.date,
            description: row.description,
            category: row.category,
          })),
      referralLink: profile.referral_code
        ? `${process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com"}/apply?ref=${encodeURIComponent(profile.referral_code)}`
        : null,
    });
  } catch (error) {
    logError(error, { action: "member/dashboard" });
    return apiError("Failed to fetch dashboard data", 500);
  }
}
