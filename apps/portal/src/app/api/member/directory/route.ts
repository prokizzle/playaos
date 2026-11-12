import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import {
  adminTeamScopeOf,
  formatAdminTeamLabel,
  getAdminTeamNamesByProfile,
  memberNameSearch,
} from "@playa-os/db/queries";
import { eventParticipations, memberCampYears, profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";

import { getMemberApiEventScope } from "@/lib/member-api-scope";
import { apiEventScopeError, type RequestEventScope } from "@/lib/request-event-scope";

/** Who counts as attending in the request's scope, as a join on the directory's profile rows. */
interface AttendanceScope {
  table: typeof eventParticipations | typeof memberCampYears;
  join: SQL | undefined;
  /** The camp year admin teams are read for. */
  year: number;
}

/**
 * The selected or single event reads confirmed participations that answered "attending"; the
 * annual path reads member_camp_years for the configured active year. With no year configured,
 * nobody is known to be attending. Never the server clock (ADR-132).
 */
function attendanceScope(scope: RequestEventScope, orgId: string): AttendanceScope | null {
  if (scope.kind === "event") {
    return {
      table: eventParticipations,
      join: and(
        eq(eventParticipations.profileId, profiles.id),
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, scope.event.id),
        eq(eventParticipations.status, "confirmed"),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
      year: scope.year,
    };
  }
  if (scope.kind === "annual") {
    return {
      table: memberCampYears,
      join: and(
        eq(memberCampYears.userId, profiles.id),
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, scope.year),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
      year: scope.year,
    };
  }
  return null;
}

/**
 * GET /api/member/directory
 * Returns member directory with search and filter support.
 * Query params:
 *   - q: search query (name)
 *   - filter: "attending" to list only members attending the scoped event or camp year
 *   - eventId: the event to scope attendance to (forwarded by middleware); defaults to the
 *     configured active camp year's event, or that year's annual rows when it has none
 *   - limit: max results (default 50)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const scope = await getMemberApiEventScope(user);
    // No configured camp year still lists members, with nobody marked attending.
    if (!(scope.kind === "year_required" && scope.reason === "no_active_year")) {
      const scopeError = apiEventScopeError(scope);
      if (scopeError) return scopeError;
    }

    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get("q")?.trim();
    const filter = searchParams.get("filter");
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);
    const orgId = user.orgId;
    const filterAttending = filter === "attending";
    const attendance = attendanceScope(scope, orgId);

    // Build conditions for profiles
    const conditions = [
      eq(profiles.orgId, orgId),
      inArray(profiles.role, ["member", "admin", "super_admin"]),
      eq(profiles.isTestAccount, false),
    ];

    if (searchQuery) {
      conditions.push(memberNameSearch(profiles.name, searchQuery));
    }

    // Filtering by attendance joins the scope's attendance rows server-side, so an empty result
    // naturally yields no members. With no scope, nobody is attending.
    if (filterAttending && !attendance) {
      return apiSuccess({ members: [], total: 0, limit, offset });
    }

    let membersQuery = dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
        profilePhotoPath: profiles.profilePhotoPath,
        yearJoined: profiles.yearJoined,
        role: profiles.role,
        bio: profiles.bio,
        is747Alumni: sql<boolean>`(${profiles.customFields} ->> 'is747Alumni')::boolean`,
      })
      .from(profiles)
      .$dynamic();
    let countQuery = dbAdmin.select({ count: sql<number>`count(*)` }).from(profiles).$dynamic();

    if (filterAttending && attendance) {
      membersQuery = membersQuery.innerJoin(attendance.table, attendance.join);
      countQuery = countQuery.innerJoin(attendance.table, attendance.join);
    }

    const [members, countResult] = await Promise.all([
      membersQuery
        .where(and(...conditions))
        .orderBy(asc(profiles.name))
        .limit(limit)
        .offset(offset),
      countQuery.where(and(...conditions)),
    ]);

    // yearsAttended stays the annual history across every camp year.
    const memberIds = members.map((m) => m.id);
    const campYears =
      memberIds.length > 0
        ? await dbAdmin
            .select({
              userId: memberCampYears.userId,
              year: memberCampYears.year,
            })
            .from(memberCampYears)
            .where(and(eq(memberCampYears.orgId, orgId), inArray(memberCampYears.userId, memberIds)))
        : [];

    const [attendingRows, teamNames] = await Promise.all([
      attendance && memberIds.length > 0
        ? dbAdmin
            .select({ id: profiles.id })
            .from(profiles)
            .innerJoin(attendance.table, attendance.join)
            .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, memberIds)))
        : Promise.resolve([]),
      // The scoped event's teams, or the annual year's event-less ones (ADR-132, playa-0i3qp.11.2.66).
      attendance && (scope.kind === "event" || scope.kind === "annual")
        ? getAdminTeamNamesByProfile(orgId, adminTeamScopeOf(scope), memberIds)
        : Promise.resolve(new Map<string, string[]>()),
    ]);
    const attendingSet = new Set(attendingRows.map((row) => row.id));

    const yearsMap = new Map<string, number[]>();
    for (const cy of campYears) {
      const years = yearsMap.get(cy.userId) || [];
      years.push(cy.year);
      yearsMap.set(cy.userId, years);
    }

    const total = Number(countResult[0]?.count ?? 0);

    return apiSuccess({
      members: members.map((m) => {
        const isAdmin = m.role === "admin" || m.role === "super_admin";
        const parts = (m.name || "").trim().split(/\s+/);
        const abbreviatedName =
          parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
        return {
          id: m.id,
          name: isAdmin ? m.name : abbreviatedName,
          profilePhotoUrl: m.profilePhotoPath,
          yearJoined: m.yearJoined,
          yearsAttended: yearsMap.get(m.id)?.sort((a, b) => a - b) || [],
          isAttendingThisYear: attendingSet.has(m.id),
          role: m.role,
          bio: m.bio,
          adminTitle: formatAdminTeamLabel(teamNames.get(m.id)),
          is747Alumni: m.is747Alumni,
        };
      }),
      total,
      limit,
      offset,
    });
  } catch (error) {
    logError(error, { action: "member/directory" });
    return apiError("Failed to fetch directory", 500);
  }
}
