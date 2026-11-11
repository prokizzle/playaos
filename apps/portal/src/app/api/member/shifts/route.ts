import type { NextRequest } from "next/server";

import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { loadShiftEventParticipation } from "@playa-os/portal-data/shifts/event-participation";
import {
  hasAttendanceWindow,
  isEligibleForShiftDate,
  loadEventAttendanceWindowRequirement,
  signUpMemberForShift,
} from "@playa-os/portal-data/shifts/signup-guards";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, count, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";

import { getMemberApiEventScope } from "@/lib/member-api-scope";
import { apiEventScopeError, type RenderableEventScope } from "@/lib/request-event-scope";

const signupSchema = z.object({
  shiftId: z.string().min(1, "shiftId is required"),
});

/** The scope a shifts request reads: the selected or single event, or the configured annual year. */
type ShiftScope = RenderableEventScope;

interface MemberShiftContext {
  profile: { id: string; status: string | null } | null;
  arrivalDate: string | null;
  departureDate: string | null;
  /** Event path: a confirmed participation not answered "not_attending". Annual path: always. */
  participates: boolean;
}

async function loadAttendance(userId: string, orgId: string, scope: ShiftScope) {
  if (scope.kind === "event") return loadShiftEventParticipation(dbAdmin, orgId, scope.event.id, userId);
  const campYear = await dbAdmin.query.memberCampYears.findFirst({
    columns: { arrivalDate: true, departureDate: true },
    where: and(
      eq(memberCampYears.userId, userId),
      eq(memberCampYears.year, scope.year),
      eq(memberCampYears.orgId, orgId),
    ),
  });
  return {
    arrivalDate: campYear?.arrivalDate ?? null,
    departureDate: campYear?.departureDate ?? null,
    participates: true,
  };
}

async function fetchMemberShiftContext(userId: string, orgId: string, scope: ShiftScope): Promise<MemberShiftContext> {
  const [profile, attendance] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    }),
    loadAttendance(userId, orgId, scope),
  ]);
  return { profile: profile ?? null, ...attendance };
}

/**
 * GET /api/member/shifts
 * Returns available shifts and user's signups.
 * Query params:
 *   - type: "available" | "my-shifts" (default: "available")
 *   - date: YYYY-MM-DD (filter shifts on or after this date)
 *   - eventId: the event to read (forwarded by middleware); defaults to the configured active camp
 *     year's event, or that year's annual shifts when it has none. No configured year: no shifts.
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

    const scope = await getMemberApiEventScope(user);
    if (scope.kind === "year_required" && scope.reason === "no_active_year") {
      return apiSuccess({ shifts: [] });
    }
    if (scope.kind !== "event" && scope.kind !== "annual") {
      return apiEventScopeError(scope) ?? apiError("Failed to fetch shifts", 500);
    }
    const eventId = scope.kind === "event" ? scope.event.id : null;

    const { profile, arrivalDate, departureDate, participates } = await fetchMemberShiftContext(user.id, orgId, scope);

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
        .leftJoin(
          shifts,
          and(
            eq(shiftSignups.shiftId, shifts.id),
            eq(shifts.orgId, orgId),
            eventId ? eq(shifts.eventId, eventId) : undefined,
          ),
        )
        .leftJoin(shiftTypes, and(eq(shifts.shiftTypeId, shiftTypes.id), eq(shiftTypes.orgId, orgId)))
        .where(
          and(
            eq(shiftSignups.userId, user.id),
            eq(shiftSignups.orgId, orgId),
            eventId ? or(eq(shiftSignups.eventId, eventId), isNull(shiftSignups.eventId)) : undefined,
          ),
        );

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
          scope.kind === "event" ? eq(shifts.eventId, scope.event.id) : annualRows(shifts, scope.year),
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
    // The signup guard's prerequisite, so the list does not offer a signup that POST refuses: an
    // event whose ShelterManagement is on needs both travel dates. Annual dates stay optional.
    const hasRequiredWindow =
      eventId === null ||
      !(await loadEventAttendanceWindowRequirement(orgId, eventId)) ||
      hasAttendanceWindow({ arrivalDate, departureDate });

    return apiSuccess({
      shifts: shiftsData.map((shift) => {
        const currentSignups = signupCountMap.get(shift.id) ?? 0;
        const maxSlots = shift.maxSlots; // null = unlimited capacity
        const isFull = maxSlots != null && currentSignups >= maxSlots;
        const isSignedUp = userShiftIds.has(shift.id);
        const isEligible =
          profile.status === "active" &&
          participates &&
          hasRequiredWindow &&
          isEligibleForShiftDate(shift.shiftDate, arrivalDate, departureDate);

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
 * Query: eventId (forwarded by middleware) selects the event; without it, the configured active
 * camp year's event, or its annual shifts. No configured year keeps the 422 "No active camp year".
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

    const scope = await getMemberApiEventScope(user, "mutate_own");
    const signup = { orgId, targetProfileId: user.id, actorProfileId: user.id, shiftId };

    // Every guard lives in the shared `signUpMemberForShift` (PLA-979). This route is a
    // thin HTTP adapter over it: the domain function throws typed errors, and the map
    // below preserves the exact status codes this endpoint returned when the logic was
    // inlined here.
    if (scope.kind === "event") {
      // Same contract as the member shifts page action: a published event with a timezone.
      if (!scope.event.timezone) return apiError("Event not found", 404);
      await signUpMemberForShift({ ...signup, eventId: scope.event.id, timeZone: scope.event.timezone });
    } else if (scope.kind === "annual") {
      // The annual path, bound to the year the scope resolved: the guard does not re-read it.
      await signUpMemberForShift({ ...signup, annualYear: scope.year });
    } else if (scope.kind === "year_required" && scope.reason === "no_active_year") {
      // No configured year: the guard throws "No active camp year" (422).
      await signUpMemberForShift(signup);
    } else {
      return apiEventScopeError(scope) ?? apiError("Failed to sign up for shift", 500);
    }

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
