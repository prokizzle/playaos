import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { apiClientErrorResponse } from "@/lib/playaos/api-client-error-response";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { getProfileById } from "@/lib/queries";

const signupSchema = z.object({
  shiftId: z.string().min(1, "shiftId is required"),
});

/**
 * GET /api/member/shifts
 * Returns available shifts and user's signups.
 * Query params:
 *   - type: "available" | "my-shifts" (default: "available")
 *   - date: YYYY-MM-DD (filter shifts on or after this date)
 */
export async function GET(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (resolveBackend("shifts") === "legacy" && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "available";
    // The clock only sets the "on or after" display filter. It never picks the event or year:
    // with no scope sent, the API resolves its configured camp year (ADR-132).
    const dateFilter = searchParams.get("date") || new Date().toISOString().split("T")[0];

    if (resolveBackend("shifts") === "playaos") {
      const data = await (
        playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
      ).shifts.mobile({
        type: type === "my-shifts" ? "my-shifts" : "available",
        date: dateFilter,
        // The mobile app's chosen event (playa-0i3qp.11.83). The API validates it.
        eventId: searchParams.get("eventId") || undefined,
      });
      return apiSuccess(type === "my-shifts" ? { shifts: data.shifts } : data);
    }
    if (!supabase) return apiError("Unauthorized", 401);
    // Get user's profile for eligibility checking
    const currentYear = new Date().getFullYear();
    const [{ data: profileData, error: profileError }, { data: campYear, error: campYearError }] = await Promise.all([
      getProfileById(supabase, user.id, "id, status"),
      supabase
        .from("member_camp_years")
        .select("arrival_date, departure_date")
        .eq("user_id", user.id)
        .eq("year", currentYear)
        .maybeSingle(),
    ]);

    if (profileError) throw profileError;
    if (campYearError) throw campYearError;

    if (!profileData) {
      return apiError("Profile not found", 404);
    }

    const profile = {
      ...profileData,
      arrival_date: campYear?.arrival_date ?? null,
      departure_date: campYear?.departure_date ?? null,
    };

    if (type === "my-shifts") {
      // Get user's signed up shifts
      const { data: signups, error: signupsError } = await supabase
        .from("shift_signups")
        .select(
          `
          id,
          status,
          shift:shifts!shift_signups_shift_id_fkey(
            id,
            shift_date,
            start_time,
            end_time,
            max_slots,
            shift_type:shift_types(id, name, description)
          )
        `,
        )
        .eq("user_id", user.id)
        .gte("shift.shift_date", dateFilter)
        .order("shift(shift_date)", { ascending: true });

      if (signupsError) {
        throw signupsError;
      }

      return apiSuccess({
        shifts: (signups || [])
          .filter((s) => s.shift)
          .map((s) => {
            const shift = s.shift as {
              id: string;
              shift_date: string;
              start_time: string;
              end_time: string;
              max_slots: number | null;
              shift_type: { id: string; name: string; description: string | null } | null;
            };
            return {
              signupId: s.id,
              signupStatus: s.status,
              id: shift.id,
              date: shift.shift_date,
              startTime: shift.start_time,
              endTime: shift.end_time,
              maxSlots: shift.max_slots,
              type: shift.shift_type,
            };
          }),
      });
    }

    // Get available shifts with signup counts
    const { data: shifts, error: shiftsError } = await supabase
      .from("shifts")
      .select(
        `
        id,
        shift_date,
        start_time,
        end_time,
        max_slots,
        shift_type:shift_types(id, name, description),
        shift_signups!shift_signups_shift_id_fkey(count)
      `,
      )
      .gte("shift_date", dateFilter)
      .order("shift_date", { ascending: true })
      .order("start_time", { ascending: true });

    if (shiftsError) {
      throw shiftsError;
    }

    // Get user's existing signups to mark which shifts they're already on
    const { data: userSignups, error: userSignupsError } = await supabase
      .from("shift_signups")
      .select("shift_id")
      .eq("user_id", user.id);
    if (userSignupsError) throw userSignupsError;

    const userShiftIds = new Set((userSignups || []).map((s) => s.shift_id));

    return apiSuccess({
      shifts: (shifts || []).map((shift) => {
        const currentSignups = shift.shift_signups?.[0]?.count || 0;
        const maxSlots = shift.max_slots ?? 2;
        const isFull = currentSignups >= maxSlots;
        const isSignedUp = userShiftIds.has(shift.id);

        // Check eligibility based on arrival/departure dates
        let isEligible = profile.status === "active";
        if (isEligible && profile.arrival_date && profile.departure_date) {
          const shiftDate = new Date(shift.shift_date);
          const arrival = new Date(profile.arrival_date);
          const departure = new Date(profile.departure_date);
          isEligible = shiftDate >= arrival && shiftDate <= departure;
        }

        return {
          id: shift.id,
          date: shift.shift_date,
          startTime: shift.start_time,
          endTime: shift.end_time,
          type: shift.shift_type
            ? {
                id: (shift.shift_type as { id: string }).id,
                name: (shift.shift_type as { name: string }).name,
                description: (shift.shift_type as { description: string | null }).description,
              }
            : null,
          currentSignups,
          maxSlots,
          isFull,
          isSignedUp,
          isEligible,
        };
      }),
      profile: {
        arrivalDate: profile.arrival_date,
        departureDate: profile.departure_date,
        status: profile.status,
      },
    });
  } catch (error) {
    if (error instanceof ApiClientError) return apiClientErrorResponse(error);
    logError(error, { action: "member/shifts" });
    return apiError("Failed to fetch shifts", 500);
  }
}

/**
 * POST /api/member/shifts
 * Sign up for a shift.
 * Body: { shiftId: string }
 */
export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (resolveBackend("shifts") === "legacy" && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = signupSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { shiftId } = validated.data;

    if (resolveBackend("shifts") === "playaos") {
      await (
        playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
      ).shifts.memberAction({
        action: "signup",
        shiftId,
      });
      return apiSuccess({ success: true }, 201);
    }
    if (!supabase) return apiError("Unauthorized", 401);
    // Get profile and camp year
    const postYear = new Date().getFullYear();
    const [{ data: postProfile }, { data: postCampYear }] = await Promise.all([
      getProfileById(supabase, user.id, "id, status"),
      supabase
        .from("member_camp_years")
        .select("arrival_date, departure_date")
        .eq("user_id", user.id)
        .eq("year", postYear)
        .maybeSingle(),
    ]);

    if (!postProfile) {
      return apiError("Profile not found", 404);
    }

    const profile = {
      ...postProfile,
      arrival_date: postCampYear?.arrival_date ?? null,
      departure_date: postCampYear?.departure_date ?? null,
    };

    if (profile.status !== "active") {
      return apiError("Only active members can sign up for shifts", 403);
    }

    // Check shift exists and has capacity
    const { data: shift } = await supabase
      .from("shifts")
      .select(
        `
        id,
        shift_date,
        max_slots,
        shift_signups!shift_signups_shift_id_fkey(count)
      `,
      )
      .eq("id", shiftId)
      .single();

    if (!shift) {
      return apiError("Shift not found", 404);
    }

    const currentSignups = shift.shift_signups?.[0]?.count || 0;
    const maxSlots = shift.max_slots ?? 2;
    if (currentSignups >= maxSlots) {
      return apiError("Shift is full", 409);
    }

    // Check eligibility (within arrival/departure)
    if (profile.arrival_date && profile.departure_date) {
      const shiftDate = new Date(shift.shift_date);
      const arrival = new Date(profile.arrival_date);
      const departure = new Date(profile.departure_date);

      if (shiftDate < arrival || shiftDate > departure) {
        return apiError("Shift is outside your attendance dates", 400);
      }
    }

    // Check not already signed up
    const { data: existing } = await supabase
      .from("shift_signups")
      .select("id")
      .eq("shift_id", shiftId)
      .eq("user_id", user.id)
      .single();

    if (existing) {
      return apiError("Already signed up for this shift", 409);
    }

    // Create signup
    const { error: insertError } = await supabase.from("shift_signups").insert({
      shift_id: shiftId,
      user_id: user.id,
      signed_up_by_user_id: user.id,
      status: "signed_up",
    });

    if (insertError) {
      throw insertError;
    }

    return apiSuccess({ success: true }, 201);
  } catch (error) {
    if (error instanceof ApiClientError) return apiClientErrorResponse(error);
    logError(error, { action: "member/shifts" });
    return apiError("Failed to sign up for shift", 500);
  }
}

/**
 * DELETE /api/member/shifts?signupId=xxx
 * Cancel a shift signup.
 */
export async function DELETE(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (resolveBackend("shifts") === "legacy" && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const signupId = searchParams.get("signupId");

    if (!signupId) {
      return apiError("signupId is required", 400);
    }

    if (resolveBackend("shifts") === "playaos") {
      await (
        playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
      ).shifts.memberAction({
        action: "cancel",
        signupId,
      });
      return apiSuccess({ success: true });
    }
    if (!supabase) return apiError("Unauthorized", 401);
    // Verify the signup belongs to this user
    const { data: signup } = await supabase.from("shift_signups").select("id, user_id").eq("id", signupId).single();

    if (!signup || signup.user_id !== user.id) {
      return apiError("Signup not found", 404);
    }

    const { error: deleteError } = await supabase.from("shift_signups").delete().eq("id", signupId);

    if (deleteError) {
      throw deleteError;
    }

    return apiSuccess({ success: true });
  } catch (error) {
    if (error instanceof ApiClientError) return apiClientErrorResponse(error);
    logError(error, { action: "member/shifts" });
    return apiError("Failed to cancel shift signup", 500);
  }
}
