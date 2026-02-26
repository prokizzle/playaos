import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/dashboard
 * Returns aggregated dashboard data for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const year = new Date().getFullYear();

    // Fetch all dashboard data in parallel
    const [profileResult, paymentResult, shelterResult, shiftsResult, unsignedDocsResult, importantDatesResult] =
      await Promise.all([
        // Profile
        supabase
          .from("profiles")
          .select("id, name, email, role, status, referral_code")
          .eq("id", user.id)
          .single(),

        // Payment status
        supabase
          .from("user_payment_status")
          .select("amount_owed, amount_paid, payment_status")
          .eq("user_id", user.id)
          .single(),

        // Shelter assignment
        supabase
          .from("shelter_assignments")
          .select(
            `
            shelter:shelters(
              id,
              name,
              shelter_type
            )
          `,
          )
          .eq("user_id", user.id)
          .single(),

        // Upcoming shifts (next 5)
        supabase
          .from("shift_signups")
          .select(
            `
            id,
            shift:shifts(
              id,
              shift_date,
              start_time,
              end_time,
              shift_type:shift_types(name)
            )
          `,
          )
          .eq("user_id", user.id)
          .gte("shift.shift_date", new Date().toISOString().split("T")[0])
          .order("shift(shift_date)", { ascending: true })
          .limit(5),

        // Unsigned required documents count
        supabase
          .from("documents")
          .select("id", { count: "exact", head: true })
          .eq("document_type", "required")
          .eq("is_active", true),

        // Important dates
        supabase
          .from("important_dates")
          .select("id, title, date, description, category")
          .eq("year", year)
          .eq("is_visible", true)
          .gte("date", new Date().toISOString().split("T")[0])
          .order("date", { ascending: true })
          .limit(5),
      ]);

    const profile = profileResult.data;
    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const referralLink = `${process.env.NEXT_PUBLIC_APP_URL || "https://app.wafflecamp.com"}/apply?ref=${profile.referral_code}`;

    return apiSuccess({
      profile: {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        role: profile.role,
        status: profile.status,
      },
      payment: paymentResult.data
        ? {
            status: paymentResult.data.payment_status,
            amountOwed: paymentResult.data.amount_owed,
            amountPaid: paymentResult.data.amount_paid,
            remaining:
              paymentResult.data.payment_status !== "paid"
                ? (paymentResult.data.amount_owed || 0) - (paymentResult.data.amount_paid || 0)
                : 0,
          }
        : null,
      shelter: shelterResult.data?.shelter
        ? {
            id: (shelterResult.data.shelter as { id: string }).id,
            name: (shelterResult.data.shelter as { name?: string }).name,
            type: (shelterResult.data.shelter as { shelter_type: string }).shelter_type,
          }
        : null,
      upcomingShifts: (shiftsResult.data || [])
        .filter((s) => s.shift)
        .map((s) => ({
          id: s.id,
          date: (s.shift as { shift_date: string }).shift_date,
          startTime: (s.shift as { start_time: string }).start_time,
          endTime: (s.shift as { end_time: string }).end_time,
          type: ((s.shift as { shift_type: { name: string } }).shift_type as { name: string })?.name,
        })),
      unsignedDocumentsCount: unsignedDocsResult.count || 0,
      importantDates: (importantDatesResult.data || []).map((d) => ({
        id: d.id,
        title: d.title,
        date: d.date,
        description: d.description,
        category: d.category,
      })),
      referralLink,
    });
  } catch (error) {
    logError(error, { action: "member/dashboard" });
    return apiError("Failed to fetch dashboard data", 500);
  }
}
