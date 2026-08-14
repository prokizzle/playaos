import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

/**
 * GET /api/member/directory
 * Returns member directory with search and filter support.
 * Query params:
 *   - q: search query (name)
 *   - filter: "attending" to filter by camp year row existence
 *   - limit: max results (default 50)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get("q");
    const filter = searchParams.get("filter");
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);
    const currentYear = new Date().getFullYear();
    const orgId = user.orgId;
    const filterAttending = filter === "attending";

    // Build conditions for profiles
    const conditions = [
      eq(profiles.orgId, orgId),
      inArray(profiles.role, ["member", "admin", "super_admin"]),
      eq(profiles.isTestAccount, false),
    ];

    if (searchQuery) {
      conditions.push(
        sql`word_similarity(lower(immutable_unaccent(${profiles.name})), lower(immutable_unaccent(${searchQuery}))) > 0.3`,
      );
    }

    // When filtering by attendance, join member_camp_years server-side instead of
    // running a separate pre-query. Scoped to org + current year + attending so an
    // empty result naturally yields no members (no client-side short-circuit needed).
    const attendingJoin = and(
      eq(memberCampYears.userId, profiles.id),
      eq(memberCampYears.orgId, orgId),
      eq(memberCampYears.year, currentYear),
      eq(memberCampYears.attendanceResponse, "attending"),
    );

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

    if (filterAttending) {
      membersQuery = membersQuery.innerJoin(memberCampYears, attendingJoin);
      countQuery = countQuery.innerJoin(memberCampYears, attendingJoin);
    }

    const [members, countResult] = await Promise.all([
      membersQuery
        .where(and(...conditions))
        .orderBy(asc(profiles.name))
        .limit(limit)
        .offset(offset),
      countQuery.where(and(...conditions)),
    ]);

    // Fetch camp year data for all returned members to determine attendance
    const memberIds = members.map((m) => m.id);
    const campYears =
      memberIds.length > 0
        ? await dbAdmin
            .select({
              userId: memberCampYears.userId,
              year: memberCampYears.year,
              attendanceResponse: memberCampYears.attendanceResponse,
            })
            .from(memberCampYears)
            .where(and(eq(memberCampYears.orgId, orgId), inArray(memberCampYears.userId, memberIds)))
        : [];

    // admin_teams is scoped to the org's active camp year, not the server calendar year.
    const adminTeamYear = await getActiveCampYear(orgId);
    const teamNames = await getAdminTeamNamesByProfile(orgId, adminTeamYear, memberIds);

    // Build maps: attending set for current year, years attended per user
    const attendingSet = new Set<string>();
    const yearsMap = new Map<string, number[]>();
    for (const cy of campYears) {
      if (cy.year === currentYear && cy.attendanceResponse === "attending") attendingSet.add(cy.userId);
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
