import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { fromZonedTime } from "date-fns-tz";
import { and, asc, count, eq, gte, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

const signupSchema = z.object({
  shiftId: z.string().min(1, "shiftId is required"),
});

interface MemberShiftContext {
  profile: { id: string; status: string | null } | null;
  arrivalDate: string | null;
  departureDate: string | null;
}

async function fetchMemberShiftContext(userId: string, orgId: string, year: number): Promise<MemberShiftContext> {
  const [profile, campYear] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    }),
    dbAdmin.query.memberCampYears.findFirst({
      columns: { arrivalDate: true, departureDate: true },
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
    }),
  ]);

  return {
    profile: profile ?? null,
    arrivalDate: campYear?.arrivalDate ?? null,
    departureDate: campYear?.departureDate ?? null,
  };
}

function isEligibleForShiftDate(shiftDate: string, arrivalDate: string | null, departureDate: string | null): boolean {
  if (!arrivalDate && !departureDate) return true;
  const date = new Date(shiftDate);
  if (arrivalDate && date < new Date(arrivalDate)) return false;
  if (departureDate && date > new Date(departureDate)) return false;
  return true;
}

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

    const activeYear = await getActiveYear(orgId);
    if (!activeYear) {
      return apiSuccess({ shifts: [] });
    }
    const year = activeYear.year;

    const { profile, arrivalDate, departureDate } = await fetchMemberShiftContext(user.id, orgId, year);

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    if (type === "my-shifts") {
      const signupsData = await dbAdmin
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
        .leftJoin(shifts, and(eq(shiftSignups.shiftId, shifts.id), eq(shifts.orgId, orgId)))
        .leftJoin(shiftTypes, and(eq(shifts.shiftTypeId, shiftTypes.id), eq(shiftTypes.orgId, orgId)))
        .where(and(eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId)));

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

    const shiftsData = await dbAdmin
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
      .where(
        and(
          gte(shifts.shiftDate, dateFilter),
          eq(shifts.orgId, orgId),
          eq(shifts.isPublished, true),
          eq(shifts.year, year),
        ),
      )
      .orderBy(asc(shifts.shiftDate), asc(shifts.startTime));

    const shiftIds = shiftsData.map((s) => s.id);
    const signupCounts =
      shiftIds.length > 0
        ? await dbAdmin
            .select({ shiftId: shiftSignups.shiftId, cnt: count() })
            .from(shiftSignups)
            .where(
              and(
                inArray(shiftSignups.shiftId, shiftIds),
                eq(shiftSignups.orgId, orgId),
                isNull(shiftSignups.canceledAt),
                isNull(shiftSignups.waitlistedAt),
              ),
            )
            .groupBy(shiftSignups.shiftId)
        : [];
    const signupCountMap = new Map(signupCounts.map((r) => [r.shiftId, Number(r.cnt)]));

    const userSignupsData = await dbAdmin.query.shiftSignups.findMany({
      columns: { shiftId: true },
      where: and(eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId)),
    });

    const userShiftIds = new Set(userSignupsData.map((s) => s.shiftId));

    return apiSuccess({
      shifts: shiftsData.map((shift) => {
        const currentSignups = signupCountMap.get(shift.id) ?? 0;
        const maxSlots = shift.maxSlots; // null = unlimited capacity
        const isFull = maxSlots != null && currentSignups >= maxSlots;
        const isSignedUp = userShiftIds.has(shift.id);
        const isEligible =
          profile.status === "active" && isEligibleForShiftDate(shift.shiftDate, arrivalDate, departureDate);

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

    const activeYear = await getActiveYear(orgId);
    if (!activeYear) {
      return apiError("No active camp year", 422);
    }
    const year = activeYear.year;

    const { profile, arrivalDate, departureDate } = await fetchMemberShiftContext(user.id, orgId, year);

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    if (profile.status !== "active") {
      return apiError("Only active members can sign up for shifts", 403);
    }

    const shift = await dbAdmin.query.shifts.findFirst({
      columns: { id: true, shiftDate: true, maxSlots: true, isPublished: true },
      where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId), eq(shifts.year, year)),
    });

    if (!shift?.isPublished) {
      return apiError("Shift not found", 404);
    }

    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Los_Angeles" });
    if (shift.shiftDate < today) {
      return apiError("This shift has already started", 400);
    }

    if (!isEligibleForShiftDate(shift.shiftDate, arrivalDate, departureDate)) {
      return apiError("Shift is outside your attendance dates", 400);
    }

    // Serialize the capacity check + insert under a shift-row lock so two
    // concurrent signups can't over-fill a shift (PLA-951; mirrors the atomic
    // signUpForShift server action in ../../member/shifts/actions.ts).
    const outcome = await dbAdmin.transaction(async (tx) => {
      const [lockedShift] = await tx
        .select({
          maxSlots: shifts.maxSlots,
          isPublished: shifts.isPublished,
          shiftDate: shifts.shiftDate,
          startTime: shifts.startTime,
        })
        .from(shifts)
        .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId), eq(shifts.year, year)))
        .for("update");
      // Re-validate publish state, start date/time, and attendance eligibility
      // under the lock — mirrors the signUpForShift server action so a shift
      // edited between the outer read and here can't slip a signup through.
      if (!lockedShift?.isPublished) return "not_found" as const;
      const lockedNow = new Date();
      const lockedToday = lockedNow.toLocaleDateString("sv-SE", { timeZone: "America/Los_Angeles" });
      if (lockedShift.shiftDate < lockedToday) return "started" as const;
      if (lockedShift.startTime) {
        const shiftStart = fromZonedTime(`${lockedShift.shiftDate}T${lockedShift.startTime}`, "America/Los_Angeles");
        if (lockedNow >= shiftStart) return "started" as const;
      }
      if (!isEligibleForShiftDate(lockedShift.shiftDate, arrivalDate, departureDate)) return "ineligible" as const;

      const alreadySignedUp = await tx.query.shiftSignups.findFirst({
        columns: { id: true },
        where: and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId)),
      });
      if (alreadySignedUp) return "duplicate" as const;

      if (lockedShift.maxSlots != null) {
        const [countRow] = await tx
          .select({ cnt: count() })
          .from(shiftSignups)
          .where(
            and(
              eq(shiftSignups.shiftId, shiftId),
              eq(shiftSignups.orgId, orgId),
              isNull(shiftSignups.canceledAt),
              isNull(shiftSignups.waitlistedAt),
            ),
          );
        if (Number(countRow?.cnt ?? 0) >= lockedShift.maxSlots) return "full" as const;
      }

      await tx.insert(shiftSignups).values({
        shiftId,
        userId: user.id,
        signedUpByUserId: user.id,
        status: "signed_up",
        orgId,
      });
      return "ok" as const;
    });

    if (outcome === "not_found") return apiError("Shift not found", 404);
    if (outcome === "started") return apiError("This shift has already started", 400);
    if (outcome === "ineligible") return apiError("Shift is outside your attendance dates", 400);
    if (outcome === "duplicate") return apiError("Already signed up for this shift", 409);
    if (outcome === "full") return apiError("Shift is full", 409);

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

    const signup = await dbAdmin.query.shiftSignups.findFirst({
      columns: { id: true, userId: true },
      where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
    });

    if (!signup || signup.userId !== user.id) {
      return apiError("Signup not found", 404);
    }

    await dbAdmin.delete(shiftSignups).where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

    return apiSuccess({ success: true });
  } catch (error) {
    logError(error, { action: "member/shifts" });
    return apiError("Failed to cancel shift signup", 500);
  }
}
