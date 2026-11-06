import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import {
  documentSignatures,
  documents,
  importantDates,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { DuesEventRequiredError, getActiveYearDuesBalance } from "@playa-os/portal-data/payments/dues-scope";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte, inArray, notExists } from "drizzle-orm";

import { buildPortalRequestUrl } from "@/lib/request-origin";

/**
 * GET /api/member/dashboard
 * Returns aggregated dashboard data for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();
    const today = new Date().toISOString().split("T")[0];

    // Fetch all dashboard data in parallel using Drizzle
    const [profile, paymentData, shelterRow, upcomingShiftsRows, unsignedDocsRows, importantDatesRows] =
      await Promise.all([
        // Profile
        dbAdmin.query.profiles.findFirst({
          columns: { id: true, name: true, email: true, role: true, status: true, referralCode: true },
          where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
        }),

        // Dues balance for the active camp year, from the ledger that owns it (playa-0i3qp.29):
        // the annual ledger excludes event rows, so an event year reads the event. A year with
        // several events has no single balance; the dashboard shows none instead of failing.
        getActiveYearDuesBalance(orgId, user.id).catch((err: unknown) => {
          if (err instanceof DuesEventRequiredError) return undefined;
          throw err;
        }),

        // Shelter assignment with shelter info
        dbAdmin
          .select({
            shelterId: shelterAssignments.shelterId,
            shelterName: shelters.name,
            shelterType: shelters.shelterType,
          })
          .from(shelterAssignments)
          .leftJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
          .where(and(eq(shelterAssignments.userId, user.id), eq(shelterAssignments.orgId, orgId)))
          .limit(1),

        // Upcoming shifts (next 5)
        dbAdmin
          .select({
            signupId: shiftSignups.id,
            shiftId: shifts.id,
            shiftDate: shifts.shiftDate,
            startTime: shifts.startTime,
            endTime: shifts.endTime,
            shiftTypeName: shiftTypes.name,
          })
          .from(shiftSignups)
          .leftJoin(shifts, eq(shiftSignups.shiftId, shifts.id))
          .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
          .where(and(eq(shiftSignups.userId, user.id), eq(shiftSignups.orgId, orgId), gte(shifts.shiftDate, today)))
          .orderBy(asc(shifts.shiftDate))
          .limit(5),

        // Unsigned required documents count
        dbAdmin.query.documents.findMany({
          columns: { id: true },
          where: and(
            inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
            eq(documents.isActive, true),
            eq(documents.year, year),
            eq(documents.orgId, orgId),
            notExists(
              dbAdmin
                .select({ id: documentSignatures.id })
                .from(documentSignatures)
                .where(
                  and(
                    eq(documentSignatures.documentId, documents.id),
                    eq(documentSignatures.userId, user.id),
                    eq(documentSignatures.orgId, orgId),
                  ),
                ),
            ),
          ),
        }),

        // Important dates
        dbAdmin.query.importantDates.findMany({
          columns: { id: true, title: true, date: true, description: true, category: true },
          where: and(
            eq(importantDates.year, year),
            eq(importantDates.isVisible, true),
            eq(importantDates.orgId, orgId),
            gte(importantDates.date, today),
          ),
          orderBy: [asc(importantDates.date)],
          limit: 5,
        }),
      ]);

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const referralLink = buildPortalRequestUrl(
      request.headers,
      `/apply?ref=${encodeURIComponent(profile.referralCode ?? "")}`,
    );
    const shelterData = shelterRow[0] ?? null;

    return apiSuccess({
      profile: {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        role: profile.role,
        status: profile.status,
      },
      payment: paymentData
        ? {
            status: paymentData.paymentStatus,
            amountOwed: paymentData.amountOwed,
            amountPaid: paymentData.amountPaid,
            remaining:
              paymentData.paymentStatus !== "paid"
                ? (Number(paymentData.amountOwed) || 0) - (Number(paymentData.amountPaid) || 0)
                : 0,
          }
        : null,
      shelter: shelterData?.shelterId
        ? {
            id: shelterData.shelterId,
            name: shelterData.shelterName,
            type: shelterData.shelterType,
          }
        : null,
      upcomingShifts: upcomingShiftsRows
        .filter((s) => s.shiftId)
        .map((s) => ({
          id: s.signupId,
          date: s.shiftDate,
          startTime: s.startTime,
          endTime: s.endTime,
          type: s.shiftTypeName,
        })),
      unsignedDocumentsCount: unsignedDocsRows.length,
      importantDates: importantDatesRows.map((d) => ({
        id: d.id,
        title: d.title,
        date: d.date,
        description: d.description,
        category: d.category,
      })),
      referralLink,
    });
  } catch (error) {
    logError(error, { action: "member/dashboard" });
    return apiError("Failed to fetch dashboard data", 500);
  }
}
