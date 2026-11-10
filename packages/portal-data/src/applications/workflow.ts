import { dbAdmin } from "@playa-os/db/client";
import {
  applicationAuditLogs,
  applications,
  interviewBookings,
  interviewers,
  organizations,
  profiles,
} from "@playa-os/db/schema";
import { ConflictError, EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  type ApplicationStatus,
  assertValidProfileTransition,
  assertValidTransition,
  type ProfileStatus,
} from "../contracts";
import type { ApplicationAuditAction } from "../contracts/application-audit-actions";
import { syncMembersToContacts } from "../crowded/sync";
import { sendEmail } from "../email/client";
import { getEmailBaseDefaults, getEmailSendProps } from "../email/email-content";
import { getOrgApplicationReplyAddress } from "../email/reply-routing";
import { ApplicationStatusEmail, applicationStatusSubject } from "../email/templates/application-status";
import { InterviewerAssignedEmail } from "../email/templates/interviewer-assigned";
import { sendPush } from "../notifications/push";
import { assertEventWritable } from "../org/event-writable";
import {
  DeliveryNotSent,
  DeliveryRecoveryRequired,
  deliverInvitationOnce,
  getInvitationDeliverySelection,
  invitationOperationKey,
} from "./delivery-receipt";
import { getInvitationBookingUrl } from "./invitation-booking";
import { lockApplicationWithApplicant } from "./profile-write-lock";
import { transitionApplicationForOrg } from "./transition";

export type ApplicationWorkflowInput =
  | { action: "invite" }
  | { action: "assign_interviewer"; interviewerId: string | null }
  | { action: "schedule_manual"; scheduledAt: string }
  | { action: "red_flag"; flag: string }
  | { action: "interview_note"; note: string }
  | { action: "referrer"; referrerUserId: string | null }
  | {
      action: "transition";
      to: "approved" | "rejected" | "waitlisted" | "interviewed";
      reason?: string;
      activateMemberOnApproval?: boolean;
    };

export class ApplicationWorkflowError extends Error {
  constructor(
    /**
     * `event_read_only`: the application's event is archived (ADR-128/132), from the transition or phase 1.
     * `event_full`: an approval would take a seat the event does not have (playa-0i3qp.11.59).
     */
    public code: "not_found" | "validation" | "capacity" | "internal" | "conflict" | "event_read_only" | "event_full",
    message: string,
  ) {
    super(message);
  }
}

async function notificationContext(orgId: string) {
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new ApplicationWorkflowError("not_found", "Camp not found");
  return {
    name: org.name,
    origin: org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug),
  };
}

async function sendStatus(input: {
  orgId: string;
  userId: string;
  name: string | null;
  email: string | null;
  status: "invite_sent" | "approved" | "rejected" | "waitlisted";
  interviewLink?: string;
  manual?: boolean;
  applicationId: string;
  operationKey?: string;
  interviewerId?: string | null;
}) {
  if (!input.email) throw new ApplicationWorkflowError("validation", "Applicant has no email on file");
  const camp = await notificationContext(input.orgId);
  let paymentLink = input.status === "approved" ? `${camp.origin}/member/pay-dues` : undefined;
  if (paymentLink) {
    try {
      const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, input.orgId) });
      if (org?.financialProvider === "crowded" && org.crowdedChapterId && org.crowdedStatus === "active") {
        await syncMembersToContacts({
          orgId: input.orgId,
          chapterId: org.crowdedChapterId,
          profileIds: [input.userId],
        });
        const profile = await dbAdmin.query.profiles.findFirst({
          where: and(eq(profiles.id, input.userId), eq(profiles.orgId, input.orgId)),
        });
        if (!profile?.crowdedContactId) paymentLink = undefined;
      }
    } catch (error) {
      paymentLink = undefined;
      logError(error, { action: "applicationWorkflow.paymentReadiness", extra: { orgId: input.orgId } });
    }
  }
  const firstName = input.name?.split(" ")[0] || "Applicant";
  const templateId =
    input.status === "invite_sent"
      ? input.manual
        ? "application_status_invite_manual"
        : "application_status_invite"
      : (`application_status_${input.status}` as const);
  const props = await getEmailSendProps(
    templateId,
    {
      firstName,
      ...(input.interviewLink ? { interviewLink: input.interviewLink } : {}),
      ...(paymentLink ? { paymentLink } : {}),
    },
    { defaultSubject: applicationStatusSubject(input.status, camp.name), orgId: input.orgId },
  );
  const replyTo = input.manual ? await getOrgApplicationReplyAddress(input.orgId, input.applicationId) : undefined;
  const send = () =>
    sendEmail({
      to: input.email as string,
      subject: props.subject,
      react: ApplicationStatusEmail({
        firstName,
        content: props.templateContent,
        status: input.status,
        campName: camp.name,
        baseContent: props.baseContent,
        interviewLink: input.interviewLink,
        replyToSchedule: input.manual,
        paymentLink,
      }),
      immediate: Boolean(input.operationKey),
      idempotencyKey: input.operationKey,
      orgId: input.orgId,
      memberId: input.userId,
      emailType: input.status === "invite_sent" ? "interview_invite" : `application_${input.status}`,
      replyTo: replyTo || undefined,
    });
  if (input.operationKey) {
    try {
      await deliverInvitationOnce({
        orgId: input.orgId,
        applicationId: input.applicationId,
        operationKey: input.operationKey,
        interviewerId: input.interviewerId,
        send,
      });
    } catch (error) {
      if (error instanceof DeliveryRecoveryRequired) throw new ApplicationWorkflowError("conflict", error.message);
      if (error instanceof DeliveryNotSent) throw new ApplicationWorkflowError("validation", error.message);
      throw error;
    }
  } else {
    const result = await send();
    if (!result.success) throw new ApplicationWorkflowError("internal", result.error || "Notification delivery failed");
  }
}

interface InvitationPlan {
  userId: string;
  name: string | null;
  email: string | null;
  operationKey: string;
  interviewerId: string | null;
  previousInterviewerId: string | null;
  rebook: boolean;
  manual: boolean;
  externalUrl: string | null;
}

interface AssignmentResult {
  interviewerId: string | null;
  applicantName: string;
  applicantId: string;
  invited: boolean;
}

type WorkflowPhase = { kind: "done"; assignment: AssignmentResult | null } | { kind: "invite"; plan: InvitationPlan };

/**
 * Claim → send → record. The delivery receipt (claimed in `deliverInvitationOnce`) is what stops a
 * concurrent or retried request from sending twice, so the application row lock is not held across
 * the booking-token write or the provider call. Failed delivery throws before any cancellation,
 * status change or assignment. The record step re-locks the row and re-validates: a retry after an
 * accepted-but-unrecorded send re-enters here without re-sending (the receipt is `accepted`).
 */
/**
 * Run a `lockApplicationWithApplicant` call and map its outcomes to workflow errors: a missing
 * application is `not_found`, a changed applicant is `conflict` with `conflictMessage`.
 */
async function lockWorkflowApplication(
  lock: () => ReturnType<typeof lockApplicationWithApplicant>,
  conflictMessage: string,
): Promise<NonNullable<Awaited<ReturnType<typeof lockApplicationWithApplicant>>>> {
  let locked: Awaited<ReturnType<typeof lockApplicationWithApplicant>>;
  try {
    locked = await lock();
  } catch (error) {
    if (error instanceof ConflictError) throw new ApplicationWorkflowError("conflict", conflictMessage);
    if (error instanceof EventReadOnlyError) throw new ApplicationWorkflowError("event_read_only", error.message);
    if (error instanceof NotFoundError) throw new ApplicationWorkflowError("not_found", "Application not found");
    throw error;
  }
  if (!locked) throw new ApplicationWorkflowError("not_found", "Application not found");
  return locked;
}

async function sendAndRecordInvitation(input: {
  orgId: string;
  applicationId: string;
  actorProfileId: string;
  operation: ApplicationWorkflowInput;
  plan: InvitationPlan;
}): Promise<AssignmentResult | null> {
  const { orgId, applicationId, actorProfileId, operation, plan } = input;
  const camp = await notificationContext(orgId);
  const interviewLink = plan.manual
    ? undefined
    : (plan.externalUrl ?? (await getInvitationBookingUrl(orgId, applicationId, camp.origin)));
  await sendStatus({
    orgId,
    applicationId,
    userId: plan.userId,
    name: plan.name,
    email: plan.email,
    status: "invite_sent",
    operationKey: plan.operationKey,
    interviewerId: plan.interviewerId,
    manual: plan.manual,
    interviewLink,
  });
  return dbAdmin.transaction(async (tx) => {
    // The invitation email is already delivered, so this records it even if the event was archived
    // since phase 1 refused archived events (EXEMPT in applications/archived-event-writers.test.ts).
    // Lock order still holds: org, the applicant's and the interviewer's profiles (the profile
    // update and the assigned_interviewer_id foreign key), then the application.
    const locked = await lockWorkflowApplication(
      () => lockApplicationWithApplicant(tx, orgId, applicationId, [plan.interviewerId], { eventWritable: false }),
      "The invitation email was sent, but the application changed before it could be recorded. Refresh and review it.",
    );
    const [app] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
    if (!app) throw new ApplicationWorkflowError("not_found", "Application not found");
    if (app.userId !== plan.userId || locked.userId !== plan.userId) {
      throw new ApplicationWorkflowError(
        "conflict",
        "The invitation email was sent, but the application changed before it could be recorded. Refresh and review it.",
      );
    }
    const [profile] = await tx
      .select()
      .from(profiles)
      .where(and(eq(profiles.id, app.userId), eq(profiles.orgId, orgId)));
    if (!profile) throw new ApplicationWorkflowError("not_found", "Applicant not found");
    // A concurrent identical request already recorded this invitation.
    if (app.status === "invite_sent" && app.assignedInterviewerId === plan.interviewerId) return null;
    if (!plan.rebook) {
      try {
        assertValidTransition(app.status as ApplicationStatus, "invite_sent");
        assertValidProfileTransition(profile.status as ProfileStatus, "invite_sent");
      } catch {
        throw new ApplicationWorkflowError(
          "conflict",
          "The invitation email was sent, but the application changed before it could be recorded. Refresh and review it.",
        );
      }
    }
    const now = new Date().toISOString();
    const update: Partial<typeof applications.$inferInsert> = {
      status: "invite_sent",
      reviewedAt: now,
      assignedInterviewerId: plan.interviewerId,
    };
    if (plan.rebook) {
      await tx
        .update(interviewBookings)
        .set({
          status: "cancelled",
          cancelledAt: now,
          cancelledBy: actorProfileId,
          cancellationReason: "Interviewer reassigned",
        })
        .where(
          and(
            eq(interviewBookings.applicationId, applicationId),
            eq(interviewBookings.orgId, orgId),
            eq(interviewBookings.status, "confirmed"),
          ),
        );
      update.interviewScheduledAt = null;
    }
    await tx
      .update(profiles)
      .set({ status: "invite_sent" })
      .where(and(eq(profiles.id, app.userId), eq(profiles.orgId, orgId)));
    await tx
      .update(applications)
      .set(update)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
    await tx.insert(applicationAuditLogs).values({
      applicationId,
      actorUserId: actorProfileId,
      orgId,
      action: operation.action === "invite" ? "interview_invite_sent" : "interviewer_assigned",
      details: {
        interviewer_id: plan.interviewerId,
        previous_interviewer_id: plan.previousInterviewerId,
        rebook: plan.rebook,
      },
    });
    return {
      interviewerId: operation.action === "assign_interviewer" ? operation.interviewerId : null,
      applicantName: profile.name || "an applicant",
      applicantId: app.userId,
      invited: true,
    };
  });
}

/** Admin workflow core. Locks the application so mutation + audit cannot lose concurrent edits; invitations
 * use {@link sendAndRecordInvitation} so no network call runs under the lock. */
export async function runApplicationWorkflow(input: {
  orgId: string;
  applicationId: string;
  actorProfileId: string;
  operation: ApplicationWorkflowInput;
}): Promise<{ applicationId: string }> {
  const { orgId, applicationId, actorProfileId, operation } = input;
  if (operation.action === "transition") {
    const result = await transitionApplicationForOrg({
      db: dbAdmin,
      orgId,
      applicationId,
      actorProfileId,
      to: operation.to,
      reason: operation.reason,
      activateMemberOnApproval: operation.activateMemberOnApproval,
      notify: false,
    });
    if (!result.ok)
      throw new ApplicationWorkflowError(
        result.code === "invalid_transition" ? "validation" : result.code,
        result.error,
      );
    if (operation.to !== "interviewed" && result.value.profileEmail) {
      await sendStatus({
        orgId,
        applicationId,
        userId: result.value.userId,
        name: result.value.profileName,
        email: result.value.profileEmail,
        status: operation.to,
      }).catch((error: unknown) =>
        logError(error, { action: "applicationWorkflow.notification", extra: { orgId, applicationId } }),
      );
    }
    if (operation.to !== "interviewed") {
      await sendPush({
        userIds: [result.value.userId],
        orgId,
        title: "Application Update",
        body: `Your application was ${operation.to}`,
        category: `application_${operation.to}`,
        data: { type: "application", id: applicationId },
      }).catch((error: unknown) => logError(error, { action: "applicationWorkflow.push" }));
    }
    return { applicationId };
  }

  // Phase 1 (row-locked): validate and either apply the mutation or plan an invitation. No provider
  // or booking-token call runs while the application row is locked.
  const phase = await dbAdmin.transaction(async (tx): Promise<WorkflowPhase> => {
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): org, then every profile this
    // phase updates or points a foreign key at (the applicant, a referrer, an assigned interviewer),
    // then the application, then the event, which refuses an archived event (ADR-132). The applicant
    // is read unlocked first and re-checked under the application lock. An invite checks the event
    // below instead, once it knows whether this operation's invitation was already delivered.
    const locked = await lockWorkflowApplication(
      () =>
        lockApplicationWithApplicant(
          tx,
          orgId,
          applicationId,
          [
            operation.action === "referrer" ? operation.referrerUserId : null,
            operation.action === "assign_interviewer" ? operation.interviewerId : null,
          ],
          // Invitations (an invite, and an interviewer reassignment that rebooks) check the event below,
          // once they know whether this operation's invitation was already delivered.
          { eventWritable: operation.action !== "invite" && operation.action !== "assign_interviewer" },
        ),
      "The application changed while it was being updated. Try again.",
    );
    const [app] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
    if (!app || app.userId !== locked.userId) {
      throw new ApplicationWorkflowError("not_found", "Application not found");
    }
    const [profile] = await tx
      .select()
      .from(profiles)
      .where(and(eq(profiles.id, app.userId), eq(profiles.orgId, orgId)));
    if (!profile) throw new ApplicationWorkflowError("not_found", "Applicant not found");
    const now = new Date().toISOString();
    let action: ApplicationAuditAction;
    let details: Record<string, unknown> = {};
    const update: Partial<typeof applications.$inferInsert> = {};

    if (operation.action === "red_flag") {
      if (!operation.flag.trim()) throw new ApplicationWorkflowError("validation", "Flag is required");
      update.interviewRedFlags = sql`coalesce(${applications.interviewRedFlags}, '[]'::jsonb) || ${JSON.stringify([{ flag: operation.flag.trim(), logged_by: actorProfileId, logged_at: now }])}::jsonb`;
      action = "red_flag_added";
      details = { flag: operation.flag.trim() };
    } else if (operation.action === "interview_note") {
      if (!operation.note.trim()) throw new ApplicationWorkflowError("validation", "Note is required");
      const [actor] = await tx
        .select({ name: profiles.name })
        .from(profiles)
        .where(and(eq(profiles.id, actorProfileId), eq(profiles.orgId, orgId)));
      update.interviewerNotes = sql`coalesce(${applications.interviewerNotes}, '[]'::jsonb) || ${JSON.stringify([{ interviewer: actor?.name || "Unknown", date: now, note: operation.note.trim() }])}::jsonb`;
      action = "note_added";
      details = { interviewer: actor?.name || "Unknown" };
    } else if (operation.action === "referrer") {
      if (operation.referrerUserId === app.userId)
        throw new ApplicationWorkflowError("validation", "An applicant cannot refer themselves");
      if (operation.referrerUserId) {
        const [referrer] = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(
            and(
              eq(profiles.id, operation.referrerUserId),
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["member", "admin", "super_admin"]),
            ),
          );
        // Locked FOR NO KEY UPDATE above, before the application, so its role holds until commit.
        if (!referrer) throw new ApplicationWorkflowError("validation", "That person can't be set as a referrer");
      }
      update.referredByUserId = operation.referrerUserId;
      await tx
        .update(profiles)
        .set({ referredByUserId: operation.referrerUserId })
        .where(and(eq(profiles.id, app.userId), eq(profiles.orgId, orgId)));
      action = "referrer_updated";
      details = { referrer_user_id: operation.referrerUserId };
    } else if (operation.action === "schedule_manual") {
      const date = new Date(operation.scheduledAt);
      if (Number.isNaN(date.getTime())) throw new ApplicationWorkflowError("validation", "Invalid interview date");
      assertValidTransition(app.status as ApplicationStatus, "interview_scheduled");
      assertValidProfileTransition(profile.status as ProfileStatus, "interview_scheduled");
      update.status = "interview_scheduled";
      update.interviewScheduledAt = date.toISOString();
      await tx
        .update(profiles)
        .set({ status: "interview_scheduled" })
        .where(and(eq(profiles.id, app.userId), eq(profiles.orgId, orgId)));
      action = "interview_scheduled_manually";
      details = { scheduled_at: date.toISOString(), method: "manual" };
    } else {
      const operationKey = invitationOperationKey([
        orgId,
        applicationId,
        app.updatedAt,
        app.status,
        operation.action,
        operation.action === "assign_interviewer" ? operation.interviewerId : null,
      ]);
      const priorSelection = await getInvitationDeliverySelection(orgId, operationKey);
      // A retry of an invitation the provider already accepted, whose record step failed, only
      // records it: deliverInvitationOnce does not send an accepted operation again, and the record
      // transaction is exempt (the email is out). Every other invite still refuses an archived
      // event here, before anything is written or sent. The event FOR SHARE follows the application
      // lock, in lattice order.
      //
      // An interviewer reassignment takes the same exemption. Its operation key is claimed only by
      // the invitation path below, which it reaches only when it rebooks a confirmed interview, so an
      // accepted receipt for this key means a delivered rebook invitation. A fresh reassignment has no
      // receipt, or one that is pending or failed, and is refused here like any other write.
      if (
        (operation.action === "invite" || operation.action === "assign_interviewer") &&
        priorSelection?.status !== "accepted"
      ) {
        try {
          await assertEventWritable(tx, orgId, locked.eventId);
        } catch (error) {
          if (error instanceof EventReadOnlyError) throw new ApplicationWorkflowError("event_read_only", error.message);
          throw error;
        }
      }
      let interviewerId =
        operation.action === "assign_interviewer" ? operation.interviewerId : app.assignedInterviewerId;
      if (operation.action === "assign_interviewer" && interviewerId === app.assignedInterviewerId)
        return { kind: "done", assignment: null };
      if (operation.action === "invite" && priorSelection?.interviewerId) interviewerId = priorSelection.interviewerId;
      if (operation.action === "invite" && !interviewerId) {
        // Prefer the least-loaded active interviewer, scoped on both joined tables.
        const [next] = await tx
          .select({ userId: interviewers.userId })
          .from(interviewers)
          .innerJoin(profiles, and(eq(profiles.id, interviewers.userId), eq(profiles.orgId, orgId)))
          .where(
            and(
              eq(interviewers.orgId, orgId),
              eq(interviewers.isActive, true),
              inArray(profiles.role, ["admin", "super_admin"]),
            ),
          )
          .orderBy(
            sql`(select count(*) from ${applications} where ${applications.orgId} = ${orgId} and ${applications.assignedInterviewerId} = ${interviewers.userId} and ${applications.status} in ('invite_sent', 'interview_scheduled'))`,
            interviewers.userId,
          )
          .limit(1);
        interviewerId = next?.userId ?? null;
        if (!interviewerId) throw new ApplicationWorkflowError("validation", "No active interviewers available");
      }
      const interviewer = interviewerId
        ? await tx.query.interviewers.findFirst({
            where: and(
              eq(interviewers.userId, interviewerId),
              eq(interviewers.orgId, orgId),
              eq(interviewers.isActive, true),
            ),
          })
        : null;
      if (interviewerId) {
        const [target] = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(
            and(
              eq(profiles.id, interviewerId),
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["admin", "super_admin"]),
            ),
          );
        // An assigned interviewer is locked above, before the application. An invite writes nothing in
        // this phase; the record transaction locks its interviewer before setting the foreign key.
        if (!target) throw new ApplicationWorkflowError("validation", "Interviewer must be a camp admin");
      }
      let rebook = false;
      if (operation.action === "assign_interviewer" && app.assignedInterviewerId && interviewerId) {
        const bookings = await tx
          .select({ id: interviewBookings.id })
          .from(interviewBookings)
          .where(
            and(
              eq(interviewBookings.applicationId, applicationId),
              eq(interviewBookings.orgId, orgId),
              eq(interviewBookings.status, "confirmed"),
            ),
          );
        rebook = bookings.length > 0;
      }
      if (operation.action === "invite" || rebook) {
        if (!rebook) {
          assertValidTransition(app.status as ApplicationStatus, "invite_sent");
          assertValidProfileTransition(profile.status as ProfileStatus, "invite_sent");
        }
        // Nothing is written yet: the invitation is sent after this lock is released, then recorded.
        return {
          kind: "invite",
          plan: {
            userId: app.userId,
            name: profile.name,
            email: profile.email,
            operationKey,
            interviewerId,
            previousInterviewerId: app.assignedInterviewerId,
            rebook,
            manual: interviewer?.schedulingType === "manual",
            externalUrl:
              interviewer?.schedulingType === "external" && interviewer.externalSchedulingUrl
                ? interviewer.externalSchedulingUrl
                : null,
          },
        };
      }
      update.assignedInterviewerId = interviewerId;
      action = "interviewer_assigned";
      details = { interviewer_id: interviewerId, previous_interviewer_id: app.assignedInterviewerId, rebook };
    }
    await tx
      .update(applications)
      .set(update)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
    await tx
      .insert(applicationAuditLogs)
      .values({ applicationId, actorUserId: actorProfileId, orgId, action, details });
    return {
      kind: "done",
      assignment: {
        interviewerId: operation.action === "assign_interviewer" ? operation.interviewerId : null,
        applicantName: profile.name || "an applicant",
        applicantId: app.userId,
        invited: false,
      },
    };
  });
  const assignment =
    phase.kind === "done"
      ? phase.assignment
      : await sendAndRecordInvitation({ orgId, applicationId, actorProfileId, operation, plan: phase.plan });
  if (assignment?.invited) {
    await sendPush({
      userIds: [assignment.applicantId],
      orgId,
      title: "Interview Invitation",
      body: "Schedule your camp interview",
      category: "interview_invite",
      data: { type: "application", id: applicationId },
    }).catch((error: unknown) => logError(error, { action: "applicationWorkflow.push" }));
  }
  if (assignment?.interviewerId) {
    const interviewer = await dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, assignment.interviewerId), eq(profiles.orgId, orgId)),
    });
    if (interviewer?.email) {
      const camp = await notificationContext(orgId);
      await sendEmail({
        to: interviewer.email,
        subject: `New vibe check assignment: ${assignment.applicantName}`,
        react: InterviewerAssignedEmail({
          interviewerFirstName: interviewer.name?.split(" ")[0] || "Interviewer",
          applicantName: assignment.applicantName,
          applicationUrl: `${camp.origin}/admin/applications/${applicationId}`,
          baseContent: getEmailBaseDefaults(camp.name),
        }),
        memberId: interviewer.id,
        orgId,
        emailType: "interviewer_assigned",
      }).catch((error: unknown) => logError(error, { action: "applicationWorkflow.assignmentEmail" }));
      await sendPush({
        userIds: [interviewer.id],
        orgId,
        title: "Interview Assignment",
        body: `You've been assigned to interview ${assignment.applicantName}`,
        category: "interviewer_assigned",
        data: { type: "application", id: applicationId },
      }).catch((error: unknown) => logError(error, { action: "applicationWorkflow.push" }));
    }
  }
  return { applicationId };
}
