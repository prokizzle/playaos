import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, count, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@/lib/drizzle/schema/schema";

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "available";
    const dateFilter = searchParams.get("date") || new Date().toISOString().split("T")[0];
    const orgId = user.orgId;

    // Get user's profile for eligibility checking
    const currentYear = new Date().getFullYear();
    const [profile, campYear] = await Promise.all([
      db.query.profiles.findFirst({
        columns: { id: true, status: true },
        where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
      }),
      db.query.memberCampYears.findFirst({
        columns: { arrivalDate: true, departureDate: true },
        where: and(
          eq(memberCampYears.userId, user.id),
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, orgId),
        ),
      }),
    ]);

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const arrivalDate = campYear?.arrivalDate ?? null;
    const departureDate = campYear?.departureDate ?? null;

    if (type === "my-shifts") {
      // Get user's signed up shifts with shift and shift type details via explicit joins
      const signupsData = await db
        .select({
          signupId: shiftSignups.id,
          signupStatus: shiftSignups.status,
          shiftId: shifts.id,
          shiftDate: shifts.shiftDate,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          maxSlots: shifts.maxSlots,
          shiftTypeId: shiftTypes.id,
          shiftTypeName: shiftTypes.name,
          shiftTypeDescription: shiftTypes.description,
        })
        .from(shiftSignups)
        .leftJoin(shifts, eq(shiftSignups.shiftId, shifts.id))
        .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
        .where(and(eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId)));

      // Filter by date and sort
      const filteredSignups = signupsData
        .filter((s) => s.shiftId && s.shiftDate && s.shiftDate >= dateFilter)
        .sort((a, b) => ((a.shiftDate ?? "") > (b.shiftDate ?? "") ? 1 : -1));

      return apiSuccess({
        shifts: filteredSignups.map((s) => ({
          signupId: s.signupId,
          signupStatus: s.signupStatus,
          id: s.shiftId,
          date: s.shiftDate,
          startTime: s.startTime,
          endTime: s.endTime,
          maxSlots: s.maxSlots,
          type: s.shiftTypeId
            ? {
                id: s.shiftTypeId,
                name: s.shiftTypeName,
                description: s.shiftTypeDescription,
              }
            : null,
        })),
      });
    }

    // Get available shifts with type info via explicit join
    const shiftsData = await db
      .select({
        id: shifts.id,
        shiftDate: shifts.shiftDate,
        startTime: shifts.startTime,
        endTime: shifts.endTime,
        maxSlots: shifts.maxSlots,
        shiftTypeId: shiftTypes.id,
        shiftTypeName: shiftTypes.name,
        shiftTypeDescription: shiftTypes.description,
      })
      .from(shifts)
      .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
      .where(and(gte(shifts.shiftDate, dateFilter), eq(shifts.orgId, orgId)))
      .orderBy(asc(shifts.shiftDate), asc(shifts.startTime));

    // Get signup counts for all returned shifts
    const shiftIds = shiftsData.map((s) => s.id);
    const signupCounts =
      shiftIds.length > 0
        ? await db
            .select({ shiftId: shiftSignups.shiftId, cnt: count() })
            .from(shiftSignups)
            .where(inArray(shiftSignups.shiftId, shiftIds))
            .groupBy(shiftSignups.shiftId)
        : [];
    const signupCountMap = new Map(signupCounts.map((r) => [r.shiftId, Number(r.cnt)]));

    // Get user's existing signups to mark which shifts they're already on
    const userSignupsData = await db.query.shiftSignups.findMany({
      columns: { shiftId: true },
      where: and(eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId)),
    });

    const userShiftIds = new Set(userSignupsData.map((s) => s.shiftId));

    return apiSuccess({
      shifts: shiftsData.map((shift) => {
        const currentSignups = signupCountMap.get(shift.id) ?? 0;
        const maxSlots = shift.maxSlots ?? 2;
        const isFull = currentSignups >= maxSlots;
        const isSignedUp = userShiftIds.has(shift.id);

        // Check eligibility based on arrival/departure dates
        let isEligible = profile.status === "active";
        if (isEligible && arrivalDate && departureDate) {
          const shiftDate = new Date(shift.shiftDate);
          const arrival = new Date(arrivalDate);
          const departure = new Date(departureDate);
          isEligible = shiftDate >= arrival && shiftDate <= departure;
        }

        return {
          id: shift.id,
          date: shift.shiftDate,
          startTime: shift.startTime,
          endTime: shift.endTime,
          type: shift.shiftTypeId
            ? {
                id: shift.shiftTypeId,
                name: shift.shiftTypeName,
                description: shift.shiftTypeDescription,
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
        arrivalDate,
        departureDate,
        status: profile.status,
      },
    });
  } catch (error) {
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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = signupSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { shiftId } = validated.data;
    const orgId = user.orgId;

    // Get profile and camp year
    const postYear = new Date().getFullYear();
    const [postProfile, postCampYear] = await Promise.all([
      db.query.profiles.findFirst({
        columns: { id: true, status: true },
        where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
      }),
      db.query.memberCampYears.findFirst({
        columns: { arrivalDate: true, departureDate: true },
        where: and(
          eq(memberCampYears.userId, user.id),
          eq(memberCampYears.year, postYear),
          eq(memberCampYears.orgId, orgId),
        ),
      }),
    ]);

    if (!postProfile) {
      return apiError("Profile not found", 404);
    }

    const arrivalDate = postCampYear?.arrivalDate ?? null;
    const departureDate = postCampYear?.departureDate ?? null;

    if (postProfile.status !== "active") {
      return apiError("Only active members can sign up for shifts", 403);
    }

    // Check shift exists and has capacity
    const shift = await db.query.shifts.findFirst({
      columns: { id: true, shiftDate: true, maxSlots: true },
      where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
    });

    if (!shift) {
      return apiError("Shift not found", 404);
    }

    const [signupCountRow] = await db
      .select({ cnt: count() })
      .from(shiftSignups)
      .where(eq(shiftSignups.shiftId, shiftId));
    const currentSignups = Number(signupCountRow?.cnt ?? 0);
    const maxSlots = shift.maxSlots ?? 2;
    if (currentSignups >= maxSlots) {
      return apiError("Shift is full", 409);
    }

    // Check eligibility (within arrival/departure)
    if (arrivalDate && departureDate) {
      const shiftDate = new Date(shift.shiftDate);
      const arrival = new Date(arrivalDate);
      const departure = new Date(departureDate);

      if (shiftDate < arrival || shiftDate > departure) {
        return apiError("Shift is outside your attendance dates", 400);
      }
    }

    // Check not already signed up
    const existing = await db.query.shiftSignups.findFirst({
      columns: { id: true },
      where: and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId)),
    });

    if (existing) {
      return apiError("Already signed up for this shift", 409);
    }

    // Create signup
    await db.insert(shiftSignups).values({
      shiftId,
      userId: user.id,
      signedUpByUserId: user.id,
      status: "signed_up",
      orgId,
    });

    return apiSuccess({ success: true }, 201);
  } catch (error) {
    logError(error, { action: "member/shifts" });
    return apiError("Failed to sign up for shift", 500);
  }
}

/**
 * DELETE /api/member/shifts?signupId=xxx
 * Cancel a shift signup.
 */
export async function DELETE(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const signupId = searchParams.get("signupId");

    if (!signupId) {
      return apiError("signupId is required", 400);
    }

    const orgId = user.orgId;

    // Verify the signup belongs to this user
    const signup = await db.query.shiftSignups.findFirst({
      columns: { id: true, userId: true },
      where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
    });

    if (!signup || signup.userId !== user.id) {
      return apiError("Signup not found", 404);
    }

    await db.delete(shiftSignups).where(eq(shiftSignups.id, signupId));

    return apiSuccess({ success: true });
  } catch (error) {
    logError(error, { action: "member/shifts" });
    return apiError("Failed to cancel shift signup", 500);
  }
}
