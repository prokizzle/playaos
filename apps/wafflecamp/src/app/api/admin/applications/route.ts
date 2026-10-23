import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";

const CURRENT_YEAR = new Date().getFullYear();

/**
 * GET /api/admin/applications
 * Returns list of applications for admin review.
 * Query params:
 *   - status: filter by status (pending, invite_sent, interviewed, approved, rejected, waitlisted)
 *   - q: search query (name/email)
 *   - limit: max results (default 50)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Verify user is admin
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const searchQuery = searchParams.get("q");
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    // Build query
    let query = supabase
      .from("applications")
      .select(
        `
        id,
        status,
        submitted_at,
        year,
        burning_man_before,
        shelter_type,
        ticket_status,
        build_available,
        strike_available,
        interview_scheduled_at,
        interviewed_at,
        assigned_interviewer_id,
        referred_by_user_id,
        user:profiles!applications_user_id_fkey(id, name, email, profile_photo_path),
        referrer:profiles!applications_referred_by_user_id_fkey(id, name)
      `,
        { count: "exact" },
      )
      .eq("year", CURRENT_YEAR)
      .order("submitted_at", { ascending: false });

    // Apply status filter
    if (status && status !== "all") {
      query = query.eq("status", status);
    } else {
      // Exclude drafts by default
      query = query.neq("status", "draft");
    }

    // Apply pagination
    query = query.range(offset, offset + limit - 1);

    const { data: applications, error: queryError, count } = await query;

    if (queryError) {
      throw queryError;
    }

    // Filter by search query (name/email) - done client-side for simplicity
    let filteredApps = applications || [];
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      filteredApps = filteredApps.filter((app) => {
        const user = app.user as { name?: string; email?: string } | null;
        return user?.name?.toLowerCase().includes(q) || user?.email?.toLowerCase().includes(q);
      });
    }

    // Transform for mobile
    const transformedApps = filteredApps.map((app) => {
      const appUser = app.user as { id: string; name?: string; email?: string; profile_photo_path?: string } | null;
      const referrer = app.referrer as { id: string; name?: string } | null;

      return {
        id: app.id,
        status: app.status,
        submittedAt: app.submitted_at,
        year: app.year,
        isVirginBurner: !app.burning_man_before,
        shelterType: app.shelter_type,
        ticketStatus: app.ticket_status,
        buildAvailable: app.build_available,
        strikeAvailable: app.strike_available,
        interviewScheduledAt: app.interview_scheduled_at,
        interviewedAt: app.interviewed_at,
        hasInterviewer: !!app.assigned_interviewer_id,
        applicant: {
          id: appUser?.id,
          name: appUser?.name,
          email: appUser?.email,
          profilePhotoUrl: appUser?.profile_photo_path,
        },
        referredBy: referrer
          ? {
              id: referrer.id,
              name: referrer.name,
            }
          : null,
      };
    });

    return apiSuccess({
      applications: transformedApps,
      total: count || 0,
      limit,
      offset,
    });
  } catch (error) {
    logError(error, { action: "admin/applications" });
    return apiError("Failed to fetch applications", 500);
  }
}
