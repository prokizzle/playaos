import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get("q");
    const filter = searchParams.get("filter");
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);
    const currentYear = new Date().getFullYear();

	    // If filtering by attending, get user IDs from member_camp_years first
	    let attendingUserIds: string[] | null = null;
	    if (filter === "attending") {
	      const { data: campYears } = await supabase
	        .from("member_camp_years")
	        .select("user_id")
	        .eq("year", currentYear)
	        .eq("attendance_response", "attending");
	      attendingUserIds = (campYears || []).map((r: { user_id: string }) => r.user_id);
	    }

    // Build query - only show members and admins (including super_admins)
    let query = supabase
      .from("profiles")
      .select("id, name, profile_photo_path, year_joined, role, bio, admin_title, is_747_alumni", { count: "exact" })
      .in("role", ["member", "admin", "super_admin"])
      .order("name", { ascending: true });

    // Apply search filter
    if (searchQuery) {
      query = query.ilike("name", `%${searchQuery}%`);
    }

    // Apply attendance filter
    if (filter === "attending" && attendingUserIds) {
      query = query.in("id", attendingUserIds);
    }

    // Apply pagination
    query = query.range(offset, offset + limit - 1);

    const { data: members, error: queryError, count } = await query;

    if (queryError) {
      throw queryError;
    }

	    // Fetch camp year data for all returned members to determine attendance
	    const memberIds = (members || []).map((m) => m.id);
	    const { data: campYears } =
	      memberIds.length > 0
	        ? await supabase
	            .from("member_camp_years")
	            .select("user_id, year, attendance_response")
	            .in("user_id", memberIds)
	        : { data: [] };

	    // Build maps: attending set for current year, years attended per user
	    const attendingSet = new Set<string>();
	    const yearsMap = new Map<string, number[]>();
	    for (const cy of campYears || []) {
	      if (cy.year === currentYear && cy.attendance_response === "attending") attendingSet.add(cy.user_id);
	      const years = yearsMap.get(cy.user_id) || [];
	      years.push(cy.year);
	      yearsMap.set(cy.user_id, years);
	    }

    return apiSuccess({
      members: (members || []).map((m) => {
        const isAdmin = m.role === "admin" || m.role === "super_admin";
        const parts = (m.name || "").trim().split(/\s+/);
        const abbreviatedName =
          parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
        return {
          id: m.id,
          name: isAdmin ? m.name : abbreviatedName,
          profilePhotoUrl: m.profile_photo_path,
          yearJoined: m.year_joined,
          yearsAttended: yearsMap.get(m.id)?.sort((a, b) => a - b) || [],
          isAttendingThisYear: attendingSet.has(m.id),
          role: m.role,
          bio: m.bio,
          adminTitle: m.admin_title,
          is747Alumni: m.is_747_alumni,
        };
      }),
      total: count || 0,
      limit,
      offset,
    });
  } catch (error) {
    logError(error, { action: "member/directory" });
    return apiError("Failed to fetch directory", 500);
  }
}
