"use server";

import { dbAdmin } from "@playa-os/db/client";
import { escapeLikePattern, memberNameSearch } from "@playa-os/db/queries";
import { applications, interviewers, interviewerWorkload, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  type ApplicationScopeResolution,
  applicationScopeCondition,
  type ResolvedApplicationScope,
  resolveApplicationScope,
} from "@playa-os/portal-data/applications/application-scope";
import { getApplicationCapacityForOrg, getApprovedApplicationCount } from "@playa-os/portal-data/applications/capacity";
import { adminReadOrFallback } from "@playa-os/portal-infra/errors";
import { and, desc, eq, ilike, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

interface ApplicationFilters {
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

/** Capacity scope for a resolved application scope: the event's, or the year's annual rows. */
function capacityScope(scope: ResolvedApplicationScope) {
  return scope.eventId ? { year: scope.year, eventId: scope.eventId } : { year: scope.year };
}

/**
 * The scope the admin applications page shows (ADR-132): the active camp year's event, or its
 * annual path. Never the server clock. The page renders a notice for any other outcome.
 */
export async function getApplicationListScope(): Promise<ApplicationScopeResolution["status"]> {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    return (await resolveApplicationScope(orgId)).status;
  }, "no_active_year" as const);
}

async function resolvedScope(orgId: string): Promise<ResolvedApplicationScope | null> {
  const resolution = await resolveApplicationScope(orgId);
  return resolution.status === "resolved" ? { year: resolution.year, eventId: resolution.eventId } : null;
}

export async function getApprovedCount() {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    const scope = await resolvedScope(orgId);
    return scope ? getApprovedApplicationCount(orgId, dbAdmin, capacityScope(scope)) : 0;
  }, 0);
}

export async function checkCapacity(): Promise<{ atCapacity: boolean; current: number; limit: number }> {
  return adminReadOrFallback(
    async () => {
      const { orgId } = await requireAdminContext();
      const scope = await resolvedScope(orgId);
      if (!scope) return { atCapacity: false, current: 0, limit: 0 };
      return getApplicationCapacityForOrg(orgId, dbAdmin, capacityScope(scope));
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

    // Same scope as capacity: the active camp year's event, or its annual rows.
    const scope = await resolvedScope(orgId);
    if (!scope) return [];

    const referredByProfile = alias(profiles, "referred_by_profile");

    const conditions: SQL[] = [applicationScopeCondition(orgId, scope)];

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

    const search = filters.search?.trim();
    if (search) {
      conditions.push(
        or(memberNameSearch(profiles.name, search), ilike(profiles.email, `%${escapeLikePattern(search)}%`)) as SQL,
      );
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
