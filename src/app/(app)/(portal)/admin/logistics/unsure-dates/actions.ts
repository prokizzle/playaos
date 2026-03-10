"use server";

import { and, eq, isNull, or } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";

interface UnsureMember {
  id: string;
  email: string;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

export async function getUnsureDateMembers() {
  const { orgId } = await requireAdminContext();
  const currentYear = new Date().getFullYear();

  // Get all attending members' camp year data that are missing arrival or departure date
  const campYears = await db.query.memberCampYears.findMany({
    columns: { userId: true, arrivalDate: true, departureDate: true },
    where: and(
      eq(memberCampYears.year, currentYear),
      eq(memberCampYears.orgId, orgId),
      or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
    ),
  });

  if (campYears.length === 0) return { members: [] as UnsureMember[] };

  const missingUserIds = campYears.map((cy) => cy.userId);
  const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

  const profileRows = await db.query.profiles.findMany({
    columns: { id: true, email: true, firstName: true, name: true },
    where: and(eq(profiles.orgId, orgId), eq(profiles.status, "active")),
    orderBy: [profiles.name],
  });

  const filteredProfiles = profileRows.filter((p) => missingUserIds.includes(p.id));

  const members: UnsureMember[] = filteredProfiles.map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      email: p.email,
      first_name: p.firstName ?? null,
      name: p.name ?? null,
      arrival_date: cy?.arrivalDate ?? null,
      departure_date: cy?.departureDate ?? null,
    };
  });

  return { members };
}

/** Travel date nudges are handled by a third-party service. No-op. */
export async function sendDateNudge(userId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const member = await db.query.profiles.findFirst({
        columns: { id: true },
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      });
      if (!member) throw new Error("Member not found");
      // Email sending handled by third-party service.
    },
    { action: "sendDateNudge" },
  );
}

/** Bulk travel date nudges are handled by a third-party service. No-op. */
export async function sendBulkDateNudges(userIds: string[]) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      if (userIds.length === 0) return { sent: 0, failed: 0 };
      // Email sending handled by third-party service.
      return { sent: 0, failed: 0 };
    },
    { action: "sendBulkDateNudges" },
  );
}
