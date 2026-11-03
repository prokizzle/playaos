import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { escapeLikePattern, memberNameSearch } from "@playa-os/db/queries";
import { applications, profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    // Verify user is admin
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const orgId = user.orgId;
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const searchQuery = searchParams.get("q")?.trim();
    const parsedLimit = Number.parseInt(searchParams.get("limit") || "50", 10);
    const parsedOffset = Number.parseInt(searchParams.get("offset") || "0", 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 50;
    const offset = Number.isFinite(parsedOffset) ? Math.max(parsedOffset, 0) : 0;

    // Build conditions
    const conditions = [eq(applications.year, CURRENT_YEAR), eq(applications.orgId, orgId)];

    if (status && status !== "all") {
      conditions.push(eq(applications.status, status));
    } else {
      conditions.push(ne(applications.status, "draft"));
    }

    // Use aliases for multiple profile joins to avoid the `with:` recursion issue
    const applicantProfile = alias(profiles, "applicant_profile");
    const referrerProfile = alias(profiles, "referrer_profile");
    const searchCondition = searchQuery
      ? or(
          memberNameSearch(applicantProfile.name, searchQuery),
          ilike(applicantProfile.email, `%${escapeLikePattern(searchQuery)}%`),
        )
      : undefined;
    const whereCondition = searchCondition ? and(...conditions, searchCondition) : and(...conditions);

    const results = await dbAdmin
      .select({
        id: applications.id,
        status: applications.status,
        submittedAt: applications.submittedAt,
        year: applications.year,
        burningManBefore: applications.burningManBefore,
        shelterType: applications.shelterType,
        ticketStatus: applications.ticketStatus,
        buildAvailable: applications.buildAvailable,
        strikeAvailable: applications.strikeAvailable,
        interviewScheduledAt: applications.interviewScheduledAt,
        interviewedAt: applications.interviewedAt,
        assignedInterviewerId: applications.assignedInterviewerId,
        applicantId: applicantProfile.id,
        applicantName: applicantProfile.name,
        applicantEmail: applicantProfile.email,
        applicantProfilePhotoPath: applicantProfile.profilePhotoPath,
        referrerId: referrerProfile.id,
        referrerName: referrerProfile.name,
      })
      .from(applications)
      .leftJoin(applicantProfile, and(eq(applications.userId, applicantProfile.id), eq(applicantProfile.orgId, orgId)))
      .leftJoin(
        referrerProfile,
        and(eq(applications.referredByUserId, referrerProfile.id), eq(referrerProfile.orgId, orgId)),
      )
      .where(whereCondition)
      .orderBy(desc(applications.submittedAt))
      .limit(limit)
      .offset(offset);

    // Get total count
    const countResult = await dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(applications)
      .leftJoin(applicantProfile, and(eq(applications.userId, applicantProfile.id), eq(applicantProfile.orgId, orgId)))
      .where(whereCondition);
    const total = Number(countResult[0]?.count ?? 0);

    // Transform for mobile
    const transformedApps = results.map((app) => {
      return {
        id: app.id,
        status: app.status,
        submittedAt: app.submittedAt,
        year: app.year,
        isVirginBurner: app.burningManBefore === false,
        shelterType: app.shelterType,
        ticketStatus: app.ticketStatus,
        buildAvailable: app.buildAvailable,
        strikeAvailable: app.strikeAvailable,
        interviewScheduledAt: app.interviewScheduledAt,
        interviewedAt: app.interviewedAt,
        hasInterviewer: !!app.assignedInterviewerId,
        applicant: {
          id: app.applicantId,
          name: app.applicantName,
          email: app.applicantEmail,
          profilePhotoUrl: app.applicantProfilePhotoPath,
        },
        referredBy: app.referrerId
          ? {
              id: app.referrerId,
              name: app.referrerName,
            }
          : null,
      };
    });

    return apiSuccess({
      applications: transformedApps,
      total,
      limit,
      offset,
    });
  } catch (error) {
    logError(error, { action: "admin/applications" });
    return apiError("Failed to fetch applications", 500);
  }
}
