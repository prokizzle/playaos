import { and, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";

import { memberCampYears, profiles } from "../../../../../packages/db/src/schema/schema";
import { NotFoundError } from "../../lib/errors";
import { protectedProcedure, router } from "../trpc";

/**
 * Logistics router — unsure travel dates management.
 *
 * Source: src/app/(app)/(portal)/admin/logistics/unsure-dates/actions.ts
 */
export const logisticsRouter = router({
  /** Port from admin/logistics/unsure-dates/actions.ts — getUnsureDateMembers */
  getUnsureDateMembers: protectedProcedure.query(async ({ ctx }) => {
    const currentYear = new Date().getFullYear();

    // Get all attending members' camp year data that are missing arrival or departure date
    const campYears = await ctx.dbAdmin
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, ctx.orgId),
          or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
        ),
      );

    if (campYears.length === 0) return { members: [] };

    const missingUserIds = campYears.map((cy) => cy.userId);
    const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

    // Get active profiles and filter to those with missing dates
    const profileRows = await ctx.dbAdmin
      .select({
        id: profiles.id,
        email: profiles.email,
        firstName: profiles.firstName,
        name: profiles.name,
      })
      .from(profiles)
      .where(and(eq(profiles.orgId, ctx.orgId), eq(profiles.status, "active")))
      .orderBy(profiles.name);

    const filteredProfiles = profileRows.filter((p) => missingUserIds.includes(p.id));

    const members = filteredProfiles.map((p) => {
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
  }),

  /** Port from admin/logistics/unsure-dates/actions.ts — sendDateNudge */
  sendDateNudge: protectedProcedure.input(z.object({ userId: z.string() })).mutation(async ({ input, ctx }) => {
    // Verify member exists
    const [member] = await ctx.dbAdmin
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, input.userId), eq(profiles.orgId, ctx.orgId)))
      .limit(1);

    if (!member) {
      throw new NotFoundError("Member", input.userId);
    }

    // TODO: Email sending handled by third-party service (Resend/SES).
    // This is a no-op in the API layer — nudge emails will be wired via SES integration.
  }),

  /** Port from admin/logistics/unsure-dates/actions.ts — sendBulkDateNudges */
  sendBulkDateNudges: protectedProcedure
    .input(z.object({ userIds: z.array(z.string()) }))
    .mutation(async ({ input }) => {
      if (input.userIds.length === 0) return { sent: 0, failed: 0 };

      // TODO: Email sending handled by third-party service (Resend/SES).
      // This is a no-op in the API layer — nudge emails will be wired via SES integration.
      return { sent: 0, failed: 0 };
    }),
});
