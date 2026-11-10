import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { applicationAuditLogs, applications, profiles } from "@playa-os/db/schema";
import { lockApplicationProfilesForWrite } from "@playa-os/portal-data/applications/profile-write-lock";
import {
  type TransitionApplicationErrorCode,
  transitionApplicationForOrg,
} from "@playa-os/portal-data/applications/transition";
import { assertApplicationProfileSync } from "@playa-os/portal-data/contracts";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { ConflictError, EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { apiEventScopeError, getRequestEventScope } from "@/lib/request-event-scope";

import { ADMIN_APPLICATION_ACTIONS, AUDIT_ACTION_FOR } from "./audit-action";

const STALE_ANNUAL_APPLICATION =
  "This application is for the camp year, but that year now has an event; reload and decide it from the event";

/** HTTP status per `transitionApplicationForOrg` failure, for the approve action. */
const APPROVE_FAILURE_STATUS = {
  not_found: 404,
  invalid_transition: 400,
  capacity: 409,
  event_read_only: 403,
  event_full: 409,
  conflict: 409,
  internal: 500,
} as const satisfies Record<TransitionApplicationErrorCode, number>;

const actionSchema = z.object({
  action: z.enum(ADMIN_APPLICATION_ACTIONS),
  note: z.string().optional(),
  rejectionReason: z.string().optional(),
});

/**
 * GET /api/admin/applications/[id]
 * Returns detailed application info for admin review.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    // Verify user is admin (user is already a profile row)
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;

    // Use aliases for the three different profile joins to avoid the `with:` recursion issue
    const applicantProfile = alias(profiles, "applicant_profile");
    const referrerProfile = alias(profiles, "referrer_profile");
    const interviewerProfile = alias(profiles, "interviewer_profile");

    const rows = await dbAdmin
      .select({
        id: applications.id,
        status: applications.status,
        submittedAt: applications.submittedAt,
        year: applications.year,
        howHeard: applications.howHeard,
        burningManBefore: applications.burningManBefore,
        shelterType: applications.shelterType,
        shelterMates: applications.shelterMates,
        ticketStatus: applications.ticketStatus,
        buildAvailable: applications.buildAvailable,
        buildArrival: applications.buildArrival,
        buildSkills: applications.buildSkills,
        strikeAvailable: applications.strikeAvailable,
        strikeDeparture: applications.strikeDeparture,
        strikeHelp: applications.strikeHelp,
        whyJoin: applications.whyJoin,
        agreesToPrinciples: applications.agreesToPrinciples,
        interviewScheduledAt: applications.interviewScheduledAt,
        interviewedAt: applications.interviewedAt,
        interviewerNotes: applications.interviewerNotes,
        interviewRedFlags: applications.interviewRedFlags,
        decision: applications.decision,
        rejectionReason: applications.rejectionReason,
        decisionMadeAt: applications.decisionMadeAt,
        assignedInterviewerId: applications.assignedInterviewerId,
        userId: applications.userId,
        referredByUserId: applications.referredByUserId,
        applicantId: applicantProfile.id,
        applicantName: applicantProfile.name,
        applicantEmail: applicantProfile.email,
        applicantPhone: applicantProfile.phone,
        applicantProfilePhotoPath: applicantProfile.profilePhotoPath,
        referrerId: referrerProfile.id,
        referrerName: referrerProfile.name,
        interviewerPersonId: interviewerProfile.id,
        interviewerPersonName: interviewerProfile.name,
      })
      .from(applications)
      .leftJoin(applicantProfile, eq(applications.userId, applicantProfile.id))
      .leftJoin(referrerProfile, eq(applications.referredByUserId, referrerProfile.id))
      .leftJoin(interviewerProfile, eq(applications.assignedInterviewerId, interviewerProfile.id))
      .where(and(eq(applications.id, id), eq(applications.orgId, orgId)));

    const application = rows[0];

    if (!application) {
      return apiError("Application not found", 404);
    }

    return apiSuccess({
      id: application.id,
      status: application.status,
      submittedAt: application.submittedAt,
      year: application.year,
      // Applicant info
      applicant: {
        id: application.applicantId,
        name: application.applicantName,
        email: application.applicantEmail,
        phone: application.applicantPhone,
        profilePhotoUrl: application.applicantProfilePhotoPath,
      },
      // Application details
      howHeard: application.howHeard,
      burningManBefore: application.burningManBefore,
      shelterType: application.shelterType,
      shelterMates: application.shelterMates,
      ticketStatus: application.ticketStatus,
      buildAvailable: application.buildAvailable,
      buildArrival: application.buildArrival,
      buildSkills: application.buildSkills,
      strikeAvailable: application.strikeAvailable,
      strikeDeparture: application.strikeDeparture,
      strikeHelp: application.strikeHelp,
      aboutYourself: application.whyJoin,
      agreesToPrinciples: application.agreesToPrinciples,
      // Interview info
      interviewScheduledAt: application.interviewScheduledAt,
      interviewedAt: application.interviewedAt,
      interviewer: application.interviewerPersonId
        ? { id: application.interviewerPersonId, name: application.interviewerPersonName }
        : null,
      interviewerNotes: application.interviewerNotes,
      redFlags: application.interviewRedFlags,
      // Decision info
      decision: application.decision,
      rejectionReason: application.rejectionReason,
      decisionMadeAt: application.decisionMadeAt,
      // Referral
      referredBy: application.referrerId ? { id: application.referrerId, name: application.referrerName } : null,
    });
  } catch (error) {
    logError(error, { action: "admin/applications/[id]" });
    return apiError("Failed to fetch application", 500);
  }
}

/**
 * POST /api/admin/applications/[id]
 * Perform an action on an application (approve, reject, etc.)
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    // Verify user is admin
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;
    const body = await request.json();
    const validated = actionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { action, note, rejectionReason } = validated.data;

    // Get current application
    const application = await dbAdmin.query.applications.findFirst({
      columns: { id: true, status: true, userId: true, eventId: true },
      where: and(eq(applications.id, id), eq(applications.orgId, orgId)),
    });

    if (!application) {
      return apiError("Application not found", 404);
    }

    // An annual application whose configured year now belongs to an event is stale: the annual path
    // it was made on is gone (ADR-132). The scope comes from the application, not the request's
    // event selection (#2352 review).
    if (action === "approve" && !application.eventId) {
      const scope = await getRequestEventScope({ orgId, profileId: user.id, role: user.role }, "manage", {
        ignoreSelection: true,
      });
      const scopeError = apiEventScopeError(scope);
      if (scopeError) return scopeError;
      if (scope.kind !== "annual") return apiError(STALE_ANNUAL_APPLICATION, 409);
    }

    // Approval is the shared transition approveApplication runs (playa-0i3qp.11.59): it takes the seat
    // event FOR UPDATE, refuses a full one with EVENT_FULL, confirms a pending or waitlisted
    // participation, and writes the annual row. Before, this route approved past a full event.
    if (action === "approve") {
      const result = await transitionApplicationForOrg({
        db: dbAdmin,
        orgId,
        applicationId: id,
        to: "approved",
        actorProfileId: user.id,
        // The approval note lands in the transition's audit entry as `reason` (#2369 review).
        ...(note ? { reason: note } : {}),
        notify: false,
      });
      if (result.ok) return apiSuccess({ success: true, action });
      if (result.code === "event_full") {
        return Response.json({ error: result.error, code: "EVENT_FULL" }, { status: 409 });
      }
      if (result.code === "internal") return apiError("Failed to perform action", 500);
      return apiError(result.error, APPROVE_FAILURE_STATUS[result.code]);
    }

    const now = new Date().toISOString();
    let updateData: Partial<typeof applications.$inferInsert> = {};
    let profileUpdate: Partial<typeof profiles.$inferInsert> = {};

    switch (action) {
      case "reject":
        if (!rejectionReason) {
          return apiError("Rejection reason is required", 400);
        }
        updateData = {
          status: "rejected",
          decision: "rejected",
          rejectionReason: rejectionReason,
          decisionMadeAt: now,
          decisionMadeByUserId: user.id,
        };
        profileUpdate = { status: "rejected" };
        break;

      case "waitlist":
        updateData = {
          status: "waitlisted",
          decision: "waitlisted",
          decisionMadeAt: now,
          decisionMadeByUserId: user.id,
        };
        profileUpdate = { status: "waitlisted" };
        break;

      case "send_interview_invite":
        updateData = {
          status: "invite_sent",
          assignedInterviewerId: user.id,
        };
        profileUpdate = { status: "invite_sent" };
        break;

      case "mark_interviewed":
        updateData = {
          status: "interviewed",
          interviewedAt: now,
        };
        profileUpdate = { status: "interviewed" };
        break;

      case "add_note": {
        if (!note) {
          return apiError("Note is required", 400);
        }
        break;
      }
    }

    const writeProfile = Object.keys(profileUpdate).length > 0;
    // One transaction (ADR-132: an archived event refuses every action here). Lock order
    // (context/knowledge/patterns/event-row-lock-order.md): org, the applicant's profile when it is
    // updated and the acting admin's when a decider or interviewer key is set, the application,
    // then the event.
    const setsActorKey = "decisionMadeByUserId" in updateData || "assignedInterviewerId" in updateData;
    await dbAdmin.transaction(async (tx) => {
      await lockApplicationProfilesForWrite(tx, orgId, id, [
        writeProfile ? application.userId : null,
        setsActorKey ? user.id : null,
      ]);
      const [locked] = await tx
        .select({ userId: applications.userId, interviewerNotes: applications.interviewerNotes })
        .from(applications)
        .where(and(eq(applications.id, id), eq(applications.orgId, orgId)));
      // The applicant was read unlocked above: if it changed, the wrong profile is locked.
      if (!locked || locked.userId !== application.userId) {
        throw new ConflictError("Application changed while it was being updated");
      }
      if (action === "add_note" && note) {
        const existingNotes = (locked.interviewerNotes as Array<{ note: string; by: string; at: string }>) || [];
        updateData = { interviewerNotes: [...existingNotes, { note, by: user.name || user.id, at: now }] };
      }

      await tx
        .update(applications)
        .set(updateData)
        .where(and(eq(applications.id, id), eq(applications.orgId, orgId)));

      if (writeProfile) {
        await tx
          .update(profiles)
          .set(profileUpdate)
          .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

        // Postcondition: application and profile statuses are in sync
        const appStatus = updateData.status as string;
        const profileStatus = (profileUpdate as { status?: string }).status;
        if (appStatus && profileStatus) {
          assertApplicationProfileSync(appStatus, profileStatus);
        }
      }

      // Log audit entry
      await tx.insert(applicationAuditLogs).values({
        applicationId: id,
        actorUserId: user.id,
        action: AUDIT_ACTION_FOR[action],
        details: { note, rejectionReason },
        orgId,
      });
    });

    return apiSuccess({ success: true, action });
  } catch (error) {
    if (error instanceof EventReadOnlyError) return apiError(error.message, 403);
    if (error instanceof ConflictError) return apiError(error.message, 409);
    if (error instanceof NotFoundError) return apiError("Application not found", 404);
    logError(error, { action: "admin/applications/[id]" });
    return apiError("Failed to perform action", 500);
  }
}
