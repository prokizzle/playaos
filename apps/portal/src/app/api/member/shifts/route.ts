import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { isEligibleForShiftDate, signUpMemberForShift } from "@playa-os/portal-data/shifts/signup-guards";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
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

    // Every guard lives in the shared `signUpMemberForShift` (PLA-979). This route is a
    // thin HTTP adapter over it: the domain function throws typed errors, and the map
    // below preserves the exact status codes this endpoint returned when the logic was
    // inlined here.
    await signUpMemberForShift({ orgId, targetProfileId: user.id, actorProfileId: user.id, shiftId });

    return apiSuccess({ success: true }, 201);
  } catch (error) {
    // Preserve the pre-PLA-979 status codes exactly: 404 shift/profile missing,
    // 403 inactive member, 409 duplicate or full, 400 started or outside attendance
    // dates, 422 no active year. External callers depend on these.
    if (error instanceof NotFoundError) return apiError(error.message, 404);
    if (error instanceof ForbiddenError) return apiError(error.message, 403);
    if (error instanceof ConflictError) return apiError(error.message, 409);
    if (error instanceof ValidationError) {
      return apiError(error.message, error.message === "No active camp year" ? 422 : 400);
    }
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
