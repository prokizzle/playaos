"use server";

import { dbAdmin } from "@playa-os/db/client";
import { applications, interviewers, interviewerWorkload, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getApplicationCapacityForOrg, getApprovedApplicationCount } from "@playa-os/portal-data/applications/capacity";
import { adminReadOrFallback } from "@playa-os/portal-infra/errors";
import { and, desc, eq, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

interface ApplicationFilters {
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

export async function getApprovedCount() {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    return getApprovedApplicationCount(orgId);
  }, 0);
}

export async function checkCapacity(): Promise<{ atCapacity: boolean; current: number; limit: number }> {
  return adminReadOrFallback(
    async () => {
      const { orgId } = await requireAdminContext();
      return getApplicationCapacityForOrg(orgId);
    },
    { atCapacity: false, current: 0, limit: 0 },
  );
}

export async function getApplications(statusOrFilters?: string | ApplicationFilters) {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();

    // Normalize filters
    const filters: ApplicationFilters =
      typeof statusOrFilters === "string" ? { status: statusOrFilters } : statusOrFilters || {};

    const currentYear = new Date().getFullYear();

    const referredByProfile = alias(profiles, "referred_by_profile");

    const conditions: SQL[] = [eq(applications.orgId, orgId), eq(applications.year, currentYear)];

    if (filters.status && filters.status !== "all") {
      conditions.push(eq(applications.status, filters.status));
    }

    if (filters.virginBurner !== undefined) {
      conditions.push(eq(applications.burningManBefore, !filters.virginBurner));
    }

    if (filters.hasReferral !== undefined) {
      if (filters.hasReferral) {
        conditions.push(isNotNull(applications.referredByUserId));
      } else {
        conditions.push(isNull(applications.referredByUserId));
      }
    }

    const rows = await dbAdmin
      .select({
        application: applications,
        profile: {
          id: profiles.id,
          name: profiles.name,
          email: profiles.email,
          phone: profiles.phone,
        },
        referred_by: {
          id: referredByProfile.id,
          name: referredByProfile.name,
        },
      })
      .from(applications)
      .leftJoin(profiles, and(eq(applications.userId, profiles.id), eq(profiles.orgId, orgId)))
      .leftJoin(
        referredByProfile,
        and(eq(applications.referredByUserId, referredByProfile.id), eq(referredByProfile.orgId, orgId)),
      )
      .where(and(...conditions))
      .orderBy(desc(applications.createdAt));

    // Flatten to match the shape callers expect (application fields + profile/referred_by)
    const data = rows.map((row) => ({
      ...row.application,
      profile: row.profile,
      referred_by: row.referred_by,
    }));

    // Client-side search filter (for name/email)
    if (filters.search && data) {
      const searchLower = filters.search.toLowerCase();
      return data.filter((app) => {
        const profile = app.profile as { name?: string | null; email?: string } | null;
        return (
          profile?.name?.toLowerCase().includes(searchLower) || profile?.email?.toLowerCase().includes(searchLower)
        );
      });
    }

    return data;
  }, []);
}

export async function getAdminUsers() {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();

    const admins = await dbAdmin.query.profiles.findMany({
      columns: { id: true, name: true },
      where: and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)),
      orderBy: [profiles.name],
    });

    return admins;
  }, []);
}

/**
 * Active interviewers for the current org (PLA-224). Used by the admin
 * manual-scheduling UI to populate the interviewer select. `id` is
 * `interviewers.id` (NOT `profiles.id`) so the value passed to
 * `scheduleInterviewManually` resolves the right row. `userId` (profiles.id)
 * is included so callers can map `application.assignedInterviewerId` —
 * which is always a profiles.id (PLA-479) — back to this interviewer's `id`
 * for the scheduler's default selection.
 */
export async function getActiveInterviewers(): Promise<
  { id: string; userId: string; name: string; isActive: boolean }[]
> {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    const rows = await dbAdmin
      .select({
        id: interviewers.id,
        userId: interviewers.userId,
        name: profiles.name,
        isActive: interviewers.isActive,
      })
      .from(interviewers)
      .leftJoin(profiles, and(eq(interviewers.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)))
      .orderBy(profiles.name);
    return rows.map((r) => ({ id: r.id, userId: r.userId, name: r.name ?? "Unknown", isActive: r.isActive }));
  }, []);
}

export async function getActiveInterviewerCount(): Promise<number> {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    const result = await dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(interviewers)
      .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)));
    return result[0]?.count ?? 0;
  }, 0);
}

export async function getInterviewerWorkload() {
  // requireAdminContext (not requireOrgContext): this is exported from the admin
  // action surface, so any authenticated member could otherwise invoke it and
  // read who is interviewing whom.
  const { orgId } = await requireAdminContext();

  // The view now projects org_id, so this filters instead of returning every
  // org's interviewers. It previously could not: dbAdmin bypasses RLS and the
  // view exposed no org column, so any admin saw the whole platform's workload.
  const workload = await dbAdmin
    .select()
    .from(interviewerWorkload)
    .where(eq(interviewerWorkload.orgId, orgId))
    .orderBy(interviewerWorkload.pendingInterviews);

  return workload;
}
