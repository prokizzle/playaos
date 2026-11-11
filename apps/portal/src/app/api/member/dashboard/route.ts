import type { NextRequest } from "next/server";

import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  importantDates,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { importantDatesScopeCondition } from "@playa-os/portal-data/dates/important-dates-scope";
import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { getMemberDuesBalance } from "@playa-os/portal-data/payments/dues-scope";
import { shiftScopeWhere } from "@playa-os/portal-data/shifts/scope";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte } from "drizzle-orm";

import { getMemberScopeDocuments } from "@/app/member/documents/load-member-documents";
import { getMemberApiEventScope, memberScopeNotice } from "@/lib/member-api-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";
import { buildPortalRequestUrl } from "@/lib/request-origin";
import { toResolvedReadScope } from "@/lib/resolved-read-scope";

/**
 * GET /api/member/dashboard
 * Returns aggregated dashboard data for the authenticated member.
 *
 * The scope comes from the request, never the server clock (ADR-132, playa-0i3qp.11.66). It is
 * `?eventId=` when given, else the org's configured camp year. A year with several events answers
 * 409 EVENT_REQUIRED. With no configured year, the response has the profile and empty sections.
 *
 * An event scope reads that event's dues ledger, shelter, shifts, documents and dates. The annual
 * scope reads the year's rows. The unsigned-document count applies the documents route's rule
 * (`getMemberScopeDocuments`), so the dashboard and the documents list always agree.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const requested = await getMemberApiEventScope(user);
    // A camp with no configured year or event yet (a fresh org, or one that never runs events)
    // gets its profile and empty sections, as the shifts route does, not an error home screen.
    const noActiveYear = requested.kind === "year_required" && requested.reason === "no_active_year";
    // No event of the configured year is open to this member: the web dashboard keeps the profile
    // hero and shows the notice in place of the scoped sections (playa-0i3qp.11.2.61).
    const scopeNotice = memberScopeNotice(requested);
    if (!noActiveYear && !scopeNotice) {
      const scopeError = apiEventScopeError(requested);
      if (scopeError) return scopeError;
    }
    const scope = requested.kind === "event" || requested.kind === "annual" ? requested : null;
    if (!scope && !noActiveYear && !scopeNotice) return apiError("Unresolved event scope", 500);
    const readScope = scope ? toResolvedReadScope(scope) : null;
    const eventId = readScope?.kind === "event" ? readScope.eventId : undefined;
    const ledger = readScope ? (eventId ? { year: readScope.year, eventId } : { year: readScope.year }) : null;
    const today = new Date().toISOString().split("T")[0];

    // Fetch all dashboard data in parallel using Drizzle
    const [profile, paymentData, shelterRow, upcomingShiftsRows, scopeDocuments, importantDatesRows] =
      await Promise.all([
        // Profile
        dbAdmin.query.profiles.findFirst({
          columns: { id: true, name: true, email: true, role: true, status: true, referralCode: true },
          where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
        }),

        // Dues balance from the scope's ledger (playa-0i3qp.29): the event's, or the year's annual one.
        ledger ? getMemberDuesBalance(orgId, user.id, ledger) : undefined,

        // Shelter assignment with shelter info
        !readScope
          ? []
          : dbAdmin
              .select({
                shelterId: shelterAssignments.shelterId,
                shelterName: shelters.name,
                shelterType: shelters.shelterType,
              })
              .from(shelterAssignments)
              .leftJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
              .where(
                and(
                  eq(shelterAssignments.userId, user.id),
                  eq(shelterAssignments.orgId, orgId),
                  eventId
                    ? and(eq(shelters.eventId, eventId), eq(shelterAssignments.eventId, eventId))
                    : annualRows(shelters, readScope.year),
                ),
              )
              .limit(1),

        // Upcoming shifts (next 5)
        !ledger
          ? []
          : dbAdmin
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
              .where(
                and(
                  eq(shiftSignups.userId, user.id),
                  eq(shiftSignups.orgId, orgId),
                  shiftScopeWhere(ledger),
                  gte(shifts.shiftDate, today),
                ),
              )
              .orderBy(asc(shifts.shiftDate))
              .limit(5),

        // The scope's documents with the member's signature state, as GET /api/member/documents reads them.
        scope ? getMemberScopeDocuments(orgId, user.id, scope) : [],

        // Important dates
        !readScope
          ? []
          : dbAdmin.query.importantDates.findMany({
              columns: { id: true, title: true, date: true, description: true, category: true },
              where: and(
                importantDatesScopeCondition(orgId, readScope),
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
      // Signable, unsigned and signable by the member: an `unavailable` document never blocks.
      unsignedDocumentsCount: scopeDocuments.filter(
        (doc) => isSignableDocumentType(doc.document_type) && !doc.is_signed && !doc.sign_unavailable_reason,
      ).length,
      importantDates: importantDatesRows.map((d) => ({
        id: d.id,
        title: d.title,
        date: d.date,
        description: d.description,
        category: d.category,
      })),
      referralLink,
      ...(scopeNotice ? { scopeNotice } : {}),
    });
  } catch (error) {
    logError(error, { action: "member/dashboard" });
    return apiError("Failed to fetch dashboard data", 500);
  }
}
