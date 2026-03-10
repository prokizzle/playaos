import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";

import { ShiftGapMembers } from "@/components/admin/shift-gap-members";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles, shiftSignups } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function ShiftGapSection() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const campYearsWithDates = await db
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, year),
          isNotNull(memberCampYears.arrivalDate),
          isNotNull(memberCampYears.departureDate),
        ),
      );

    if (campYearsWithDates.length === 0) return null;

    const campYearUserIds = campYearsWithDates.map((cy) => cy.userId);
    const campYearDateMap = new Map(
      campYearsWithDates.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
    );

    const activeProfilesRaw = await db
      .select({ id: profiles.id, name: profiles.name, email: profiles.email, phone: profiles.phone })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
          eq(profiles.status, "active"),
          inArray(profiles.id, campYearUserIds),
        ),
      );

    const activeMembers = activeProfilesRaw.map((p) => ({
      ...p,
      arrival_date: campYearDateMap.get(p.id)?.arrival_date ?? null,
      departure_date: campYearDateMap.get(p.id)?.departure_date ?? null,
    }));

    const activeIds = activeMembers.map((m) => m.id);
    const memberShiftSignups =
      activeIds.length > 0
        ? await db
            .select({ userId: shiftSignups.userId })
            .from(shiftSignups)
            .where(and(inArray(shiftSignups.userId, activeIds), ne(shiftSignups.status, "cancelled")))
        : [];

    const usersWithShifts = new Set(memberShiftSignups.map((s) => s.userId));
    const shiftGapMembers = activeMembers
      .filter((m) => !usersWithShifts.has(m.id))
      .filter((m) => m.arrival_date && m.departure_date)
      .map((m) => {
        const arrivalDate = m.arrival_date as string;
        const departureDate = m.departure_date as string;
        return {
          user_id: m.id,
          name: m.name ?? "Unknown",
          email: m.email,
          phone: m.phone,
          arrival_date: arrivalDate,
          departure_date: departureDate,
          days_attending: Math.ceil(
            (new Date(departureDate).getTime() - new Date(arrivalDate).getTime()) / (1000 * 60 * 60 * 24),
          ),
        };
      });

    if (shiftGapMembers.length === 0) return null;

    return <ShiftGapMembers members={shiftGapMembers} />;
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.shiftGap" });
    return null;
  }
}
