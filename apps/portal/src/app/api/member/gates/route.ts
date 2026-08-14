import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import {
  adminGoogleTokens,
  documentSignatures,
  documents,
  interviewers,
  memberCampYears,
  memberDuesStatus,
  profiles,
  shelters,
} from "@playa-os/db/schema";
import { RV_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import { checkAllGates, type GateCheckInput } from "@playa-os/portal-data/gates";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, ilike, or } from "drizzle-orm";

/**
 * GET /api/member/gates
 * Returns gate statuses and requirements for the authenticated member.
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
    const userId = user.id;

    // Fetch all gate data in parallel
    const [profile, campYear, duesStatusRows, signedWaiverRows, ownedShelter] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        columns: {
          name: true,
          phone: true,
          emergencyContactName: true,
          emergencyContactPhone: true,
          dietaryRestrictions: true,
          tshirtSize: true,
          role: true,
        },
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      }),

      dbAdmin.query.memberCampYears.findFirst({
        columns: { arrivalDate: true, departureDate: true, transportMode: true },
        where: and(
          eq(memberCampYears.userId, userId),
          eq(memberCampYears.year, year),
          eq(memberCampYears.orgId, orgId),
        ),
      }),

      dbAdmin
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues, hasPaidRvDues: memberDuesStatus.hasPaidRvDues })
        .from(memberDuesStatus)
        .where(
          and(eq(memberDuesStatus.userId, userId), eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year)),
        )
        .limit(1),

      // Check for signed legacy required waiver or generated waiver document
      dbAdmin
        .select({ id: documents.id })
        .from(documents)
        .innerJoin(
          documentSignatures,
          and(eq(documentSignatures.documentId, documents.id), eq(documentSignatures.userId, userId)),
        )
        .where(
          and(
            eq(documents.year, year),
            eq(documents.isActive, true),
            or(
              eq(documents.documentType, "waiver"),
              and(eq(documents.documentType, "required"), ilike(documents.name, "%waiver%")),
            ),
            eq(documents.orgId, orgId),
          ),
        )
        .limit(1),

      // Check if user OWNS any shelter this year (to check RV type)
      dbAdmin.query.shelters.findFirst({
        columns: { id: true, rvLengthFt: true, rvAmperage: true, shelterType: true },
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.year, year), eq(shelters.orgId, orgId)),
      }),
    ]);

    const duesStatus = duesStatusRows[0] ?? null;
    const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";

    // Check interviewer setup for admins
    let hasInterviewerSetup = false;
    if (isAdmin) {
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        columns: { externalSchedulingUrl: true, schedulingType: true },
        where: and(eq(interviewers.userId, userId), eq(interviewers.isActive, true), eq(interviewers.orgId, orgId)),
      });

      if (interviewer) {
        const schedulingType = interviewer.schedulingType || "google";
        const hasExternal = !!interviewer.externalSchedulingUrl;

        if (schedulingType === "google") {
          const tokens = await dbAdmin.query.adminGoogleTokens.findFirst({
            columns: { userId: true },
            where: and(eq(adminGoogleTokens.userId, userId), eq(adminGoogleTokens.orgId, orgId)),
          });
          hasInterviewerSetup = !!tokens;
        } else if (schedulingType === "manual") {
          hasInterviewerSetup = true;
        } else {
          hasInterviewerSetup = hasExternal;
        }
      }
    }

    const ownsRvShelter = ownedShelter
      ? (RV_SHELTER_TYPES as readonly string[]).includes(ownedShelter.shelterType ?? "")
      : false;

    const adminTeamNames = await getAdminTeamNamesByProfile(orgId, year, [userId]);

    const input: GateCheckInput = {
      hasPaidBaseDues: duesStatus?.hasPaidBaseDues ?? false,
      hasPaidRvDues: duesStatus?.hasPaidRvDues ?? false,
      ownsRvShelter,
      hasSignedWaiver: signedWaiverRows.length > 0,
      arrivalDate: campYear?.arrivalDate ?? null,
      departureDate: campYear?.departureDate ?? null,
      rvLengthFt: ownedShelter?.rvLengthFt ?? null,
      rvAmperage: ownedShelter?.rvAmperage ?? null,
      name: profile?.name ?? null,
      phone: profile?.phone ?? null,
      emergencyContactName: profile?.emergencyContactName ?? null,
      emergencyContactPhone: profile?.emergencyContactPhone ?? null,
      dietaryRestrictions: profile?.dietaryRestrictions ?? null,
      tshirtSize: profile?.tshirtSize ?? null,
      transportMode: campYear?.transportMode ?? null,
      isAdmin,
      adminTitle: formatAdminTeamLabel(adminTeamNames.get(userId)),
      hasInterviewerSetup,
    };

    const gateStatuses = checkAllGates(input);

    // Transform to camelCase for mobile consumption
    const transformRequirements = (
      requirements: Array<{ id: string; label: string; status: string; actionUrl?: string; actionLabel?: string }>,
    ) =>
      requirements.map((r) => ({
        id: r.id,
        label: r.label,
        status: r.status,
        actionUrl: r.actionUrl,
        actionLabel: r.actionLabel,
      }));

    return apiSuccess({
      active: {
        gate: gateStatuses.active.gate,
        status: gateStatuses.active.status,
        requirements: transformRequirements(gateStatuses.active.requirements),
        message: gateStatuses.active.message,
      },
      shift: {
        gate: gateStatuses.shift.gate,
        status: gateStatuses.shift.status,
        requirements: transformRequirements(gateStatuses.shift.requirements),
        message: gateStatuses.shift.message,
      },
      shelter: {
        gate: gateStatuses.shelter.gate,
        status: gateStatuses.shelter.status,
        requirements: transformRequirements(gateStatuses.shelter.requirements),
        message: gateStatuses.shelter.message,
      },
      overallReadiness: gateStatuses.overallReadiness,
    });
  } catch (error) {
    logError(error, { action: "member/gates" });
    return apiError("Failed to fetch gate statuses", 500);
  }
}
