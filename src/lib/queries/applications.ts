import { and, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { applications } from "@/lib/drizzle/schema/schema";

type ApplicationStatus = "pending" | "invite_sent" | "interview_scheduled" | "approved" | "waitlisted" | "rejected";

type ApplicationFilters = {
  status?: ApplicationStatus | ApplicationStatus[];
  year?: number;
  virginBurner?: boolean;
  hasReferral?: boolean;
  search?: string;
};

/**
 * Get an application by ID.
 */
export async function getApplicationById(id: string, orgId: string) {
  return db.query.applications.findFirst({
    where: and(eq(applications.id, id), eq(applications.orgId, orgId)),
    with: {
      profile_userId: {
        columns: { id: true, name: true, email: true, phone: true },
      },
    },
  });
}

/**
 * Get an application by user ID.
 */
export async function getApplicationByUserId(userId: string, orgId: string, year?: number) {
  const conditions: SQL[] = [eq(applications.userId, userId), eq(applications.orgId, orgId)];

  if (year) {
    conditions.push(eq(applications.year, year));
  }

  return db.query.applications.findFirst({
    where: and(...conditions),
  });
}

/**
 * List applications with optional filters.
 */
export async function listApplications(orgId: string, filters: ApplicationFilters = {}) {
  const conditions: SQL[] = [eq(applications.orgId, orgId)];

  if (filters.status) {
    if (Array.isArray(filters.status)) {
      conditions.push(inArray(applications.status, filters.status));
    } else {
      conditions.push(eq(applications.status, filters.status));
    }
  }
  if (filters.year) {
    conditions.push(eq(applications.year, filters.year));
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

  return db.query.applications.findMany({
    where: and(...conditions),
    with: {
      profile_userId: {
        columns: { id: true, name: true, email: true, phone: true },
      },
    },
  });
}

/**
 * Count applications by status for a given year.
 * Returns an array of applications with their status; group client-side.
 */
export async function countApplicationsByStatus(orgId: string, year?: number) {
  const conditions: SQL[] = [eq(applications.orgId, orgId)];

  if (year) {
    conditions.push(eq(applications.year, year));
  }

  return db.query.applications.findMany({
    columns: { status: true },
    where: and(...conditions),
  });
}
