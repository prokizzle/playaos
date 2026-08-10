"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray, isNull, or } from "drizzle-orm";

interface UnsureMember {
  id: string;
  email: string | null;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

/** Result shape lets the page distinguish "no active year" from "all confirmed". */
export type UnsureDateMembersResult = { kind: "no-active-year" } | { kind: "ok"; members: UnsureMember[] };

export async function getUnsureDateMembers() {
  return withErrorHandling<UnsureDateMembersResult>(
    async () => {
      const { orgId } = await requireAdminContext();

      // V3: derive year from camp's active year, not server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) return { kind: "no-active-year" };
      const currentYear = activeYear.year;

      const campYears = await dbAdmin.query.memberCampYears.findMany({
        columns: { userId: true, arrivalDate: true, departureDate: true },
        where: and(
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.attendanceResponse, "attending"),
          or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
        ),
      });

      if (campYears.length === 0) return { kind: "ok", members: [] };

      const missingUserIds = campYears.map((cy) => cy.userId);
      const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

      // Push the user-id filter to SQL via `inArray` instead of loading all
      // active profiles and filtering in memory — O(N) DB call instead of
      // O(N*M) JS filter, plus less data over the wire on large orgs.
      const profileRows = await dbAdmin.query.profiles.findMany({
        columns: { id: true, email: true, firstName: true, name: true },
        where: and(
          eq(profiles.orgId, orgId),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
          inArray(profiles.id, missingUserIds),
        ),
        orderBy: [profiles.name],
      });

      const members: UnsureMember[] = profileRows.map((p) => {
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

      return { kind: "ok", members };
    },
    { action: "getUnsureDateMembers" },
  );
}

/** Travel date nudges are handled by a third-party service. No-op. */
export async function sendDateNudge(userId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const member = await dbAdmin.query.profiles.findFirst({
        columns: { id: true },
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      });
      if (!member) throw new NotFoundError("Member");
      // Email sending handled by third-party service.
    },
    { action: "sendDateNudge" },
  );
}

/** Bulk travel date nudges are handled by a third-party service. No-op. */
export async function sendBulkDateNudges(userIds: string[]) {
  return withErrorHandling(
    async () => {
      // V2: admin gate FIRST so non-admins can't probe the action with `[]`.
      await requireAdminContext();
      if (userIds.length === 0) return { sent: 0, failed: 0 };
      // Email sending handled by third-party service.
      return { sent: 0, failed: 0 };
    },
    { action: "sendBulkDateNudges" },
  );
}
