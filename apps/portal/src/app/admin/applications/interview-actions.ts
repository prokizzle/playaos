"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  applicationAuditLogs,
  applications,
  bookingLinks,
  interviewBookings,
  interviewers,
  profiles,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { lockApplicationForEventWrite } from "@playa-os/portal-data/applications/event-write-lock";
import { lockApplicationProfilesForWrite } from "@playa-os/portal-data/applications/profile-write-lock";
import type { ApplicationStatus } from "@playa-os/portal-data/contracts";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { createInterviewBooking } from "@playa-os/portal-data/scheduling/booking";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

/** An IANA zone `Intl` recognizes; empty/whitespace is handled by the caller. */
function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

type AppTx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/**
 * Run an application write that sets no profile foreign key: org KEY SHARE, the application row
 * FOR NO KEY UPDATE, the event FOR SHARE, then `write`, in one transaction. Returns the action's
 * `{ error }` result for a missing application or an archived event, or undefined once written.
 */
async function writeUnlessArchived(
  orgId: string,
  applicationId: string,
  write: (tx: AppTx) => Promise<void>,
): Promise<{ error: string; code?: "EVENT_READ_ONLY" } | undefined> {
  try {
    await dbAdmin.transaction(async (tx) => {
      const application = await lockApplicationForEventWrite(tx, orgId, applicationId);
      if (!application) throw new NotFoundError("Application");
      await assertEventWritable(tx, orgId, application.eventId);
      await write(tx);
    });
    return undefined;
  } catch (err) {
    if (err instanceof EventReadOnlyError) return { error: err.message, code: "EVENT_READ_ONLY" };
    if (err instanceof NotFoundError) return { error: "Application not found" };
    throw err;
  }
}

export async function assignInterviewer(applicationId: string, interviewerIdParam: string | null) {
  const { orgId, userId: actorUserId } = await requireAdminContext();

  try {
    // Lock, update, and audit-log insert run in one transaction so concurrent reassignments can't
    // race: two admins assigning at once could otherwise both read the same "previous" interviewer.
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): org, the new interviewer's
    // profile (the update sets that foreign key), the application, then the event, which refuses
    // an archived event (ADR-132).
    await dbAdmin.transaction(async (tx) => {
      const locked = await lockApplicationProfilesForWrite(tx, orgId, applicationId, [interviewerIdParam]);
      // The lock returns ids as Postgres prints them (lowercase); the caller may send any case.
      if (interviewerIdParam && !locked.profiles.has(interviewerIdParam.toLowerCase())) {
        throw new NotFoundError("Interviewer");
      }
      // Read the outgoing interviewer before overwriting it so the audit log can
      // tell a "reassigned from X to Y" story (PLA-93), not just record the new id.
      const [previousApplication] = await tx
        .select({ assignedInterviewerId: applications.assignedInterviewerId })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
      if (!previousApplication) {
        throw new NotFoundError("Application");
      }
      const previousId = previousApplication.assignedInterviewerId ?? null;

      await tx
        .update(applications)
        .set({ assignedInterviewerId: interviewerIdParam })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      // Skip the audit entry for a no-op reassignment (same interviewer re-picked) —
      // otherwise it logs a confusing "Alice → Alice" line.
      if (previousId === interviewerIdParam) {
        return;
      }

      // Resolve display names for both sides of the reassignment. Both ids are
      // profiles.id (the admin picker's ids — see getAdminUsers/PLA-479).
      const idsToResolve = [...new Set([previousId, interviewerIdParam].filter((id) => id !== null))];
      const nameRows = await tx
        .select({ id: profiles.id, name: profiles.name })
        .from(profiles)
        .where(and(inArray(profiles.id, idsToResolve), eq(profiles.orgId, orgId)));
      const nameById = new Map(nameRows.map((r) => [r.id, r.name]));

      // Create audit log entry
      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "interviewer_assigned",
        details: {
          interviewer_id: interviewerIdParam,
          interviewer_name: interviewerIdParam ? (nameById.get(interviewerIdParam) ?? null) : null,
          previous_interviewer_id: previousId,
          previous_interviewer_name: previousId ? (nameById.get(previousId) ?? null) : null,
        },
        orgId,
      });
    });

    // Interviewer assignment notifications are handled by a third-party service.
    if (interviewerIdParam) {
      // interviewerIdParam comes from the admin picker, which lists profiles.id
      // (see getAdminUsers) — match on interviewers.userId, not interviewers.id.
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        columns: { userId: true },
        where: and(eq(interviewers.userId, interviewerIdParam), eq(interviewers.orgId, orgId)),
      });

      if (interviewer?.userId) {
        const application = await dbAdmin.query.applications.findFirst({
          columns: { userId: true },
          where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
        });
        let applicantName = "an applicant";
        if (application?.userId) {
          const applicantProfile = await dbAdmin.query.profiles.findFirst({
            columns: { name: true },
            where: and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)),
          });
          applicantName = applicantProfile?.name || "an applicant";
        }

        sendPush({
          userIds: [interviewer.userId],
          orgId,
          title: "Interviewer Assignment",
          body: `You've been assigned to conduct a vibe check with ${applicantName}`,
          category: "interviewer_assigned",
          data: { type: "application", id: applicationId },
        }).catch(pushNoop);
      } else {
        // The admin picker (getAdminUsers) lists all admins, not just those
        // configured in the interviewers table — the assignment itself still
        // saved, but there's no interviewer row to notify.
        logWarning("assignInterviewer: assigned admin has no interviewers row, notification skipped", {
          action: "assignInterviewer",
          extra: { applicationId, orgId, assignedProfileId: interviewerIdParam },
        });
      }
    }

    invalidate.adminApplications();
    invalidate.adminApplicationDetail(applicationId);
    track(actorUserId, EVENTS.INTERVIEWER_ASSIGNED, { applicationId, interviewerId: interviewerIdParam });
    return { success: true as const };
  } catch (err) {
    if (err instanceof EventReadOnlyError) return { error: err.message, code: "EVENT_READ_ONLY" as const };
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }
}

export async function addRedFlag(applicationId: string, flag: string) {
  const { orgId, userId: actorUserId } = await requireAdminContext();

  // One transaction, application before event (ADR-132): an archive cannot land between the check
  // and the write. The flag and its audit entry set no profile foreign key, so no profile lock.
  const result = await writeUnlessArchived(orgId, applicationId, async (tx) => {
    const [application] = await tx
      .select({ interviewRedFlags: applications.interviewRedFlags })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
    const existingFlags = (application?.interviewRedFlags as Record<string, unknown>[]) || [];
    const newFlag = {
      flag,
      logged_by: actorUserId,
      logged_at: new Date().toISOString(),
    };

    await tx
      .update(applications)
      .set({
        interviewRedFlags: [...existingFlags, newFlag],
      })
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

    // Create audit log entry
    await tx.insert(applicationAuditLogs).values({
      applicationId,
      actorUserId,
      action: "red_flag_added",
      details: { flag },
      orgId,
    });
  });
  if (result) return result;

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.RED_FLAG_ADDED, { applicationId });
  return { success: true as const };
}

export async function addInterviewNote(applicationId: string, note: string) {
  const { orgId, userId: actorUserId } = await requireAdminContext();

  const actorProfile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, name: true },
    where: and(eq(profiles.id, actorUserId), eq(profiles.orgId, orgId)),
  });

  // One transaction, application before event (ADR-132), as in `addRedFlag`.
  const result = await writeUnlessArchived(orgId, applicationId, async (tx) => {
    const [application] = await tx
      .select({ interviewerNotes: applications.interviewerNotes })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
    const existingNotes = (application?.interviewerNotes as Record<string, unknown>[]) || [];
    const newNote = {
      interviewer: actorProfile?.name || "Unknown",
      date: new Date().toISOString(),
      note,
    };

    await tx
      .update(applications)
      .set({
        interviewerNotes: [...existingNotes, newNote],
      })
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

    // Create audit log entry
    await tx.insert(applicationAuditLogs).values({
      applicationId,
      actorUserId,
      action: "note_added",
      details: { interviewer: actorProfile?.name || "Unknown" },
      orgId,
    });
  });
  if (result) return result;

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEW_NOTE_ADDED, { applicationId });
  return { success: true as const };
}

/**
 * Manually schedule an interview for an application (PLA-224).
 * Admin picks the interviewer + date/time directly, bypassing the
 * applicant self-book flow. If an interview is already scheduled, the
 * existing booking is cancelled in the new booking's transaction, so a refused
 * reschedule (archived event, taken slot) leaves it in place; its Google Calendar
 * event is cancelled after commit.
 *
 * Allowed source statuses: `invite_sent`, `interview_scheduled` (reschedule).
 * For `pending` apps, admin must send invite first (matches existing flow).
 */
export async function scheduleInterviewManually(
  applicationId: string,
  input: {
    interviewerId: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
  },
): Promise<{ success: true; bookingId: string } | { error: string; code?: "EVENT_READ_ONLY" }> {
  const { orgId, userId: actorUserId } = await requireAdminContext();

  // Validate before any database work: booking creation cannot safely fail after
  // persisting a booking because its timezone is invalid.
  const timezone = input.timezone?.trim();
  if (!applicationId || !input.interviewerId || !input.startsAt || !input.endsAt || !timezone) {
    return { error: "Missing required fields" };
  }

  if (!isValidTimeZone(timezone)) {
    return { error: "Invalid timezone" };
  }

  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return { error: "Invalid date/time" };
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    return { error: "End time must be after start time" };
  }

  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true, userId: true, status: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { error: "Application not found" };
  }

  const currentStatus = application.status as ApplicationStatus | null;
  if (currentStatus !== "invite_sent" && currentStatus !== "interview_scheduled") {
    return {
      error:
        currentStatus === "pending"
          ? "Send the vibe check invite first, then schedule manually"
          : `Cannot manually schedule from status '${currentStatus ?? "unknown"}'`,
    };
  }

  // Reschedule: the existing confirmed booking is replaced inside the new booking's transaction.
  const existing =
    currentStatus === "interview_scheduled"
      ? await dbAdmin.query.interviewBookings.findFirst({
          columns: { id: true },
          where: and(
            eq(interviewBookings.applicationId, applicationId),
            eq(interviewBookings.orgId, orgId),
            eq(interviewBookings.status, "confirmed"),
          ),
        })
      : undefined;

  // Resolve a booking link for the org. Admin manual scheduling reuses
  // whatever active link exists (the row's durationMinutes is metadata —
  // the actual duration comes from startsAt/endsAt).
  const bookingLink = await dbAdmin.query.bookingLinks.findFirst({
    columns: { id: true },
    where: and(eq(bookingLinks.orgId, orgId), eq(bookingLinks.isActive, true)),
  });
  if (!bookingLink) {
    return { error: "No active booking link configured for this org" };
  }

  // Look up applicant profile for name/email.
  const applicantProfile = await dbAdmin.query.profiles.findFirst({
    columns: { name: true, email: true },
    where: and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)),
  });
  if (!applicantProfile?.email) {
    return { error: "Applicant profile not found" };
  }

  // Verify interviewer is active + org-scoped before handing to the shared core.
  const interviewer = await dbAdmin.query.interviewers.findFirst({
    columns: { id: true, isActive: true },
    where: and(eq(interviewers.id, input.interviewerId), eq(interviewers.orgId, orgId)),
  });
  if (!interviewer) {
    return { error: "Interviewer not found" };
  }
  if (!interviewer.isActive) {
    return { error: "Interviewer is not active" };
  }

  const bookingResult = await createInterviewBooking({
    applicationId,
    orgId,
    bookingLinkId: bookingLink.id,
    interviewerId: interviewer.id,
    candidateName: applicantProfile.name ?? "Applicant",
    candidateEmail: applicantProfile.email,
    candidateTimezone: timezone,
    startsAt,
    endsAt,
    replaces: existing
      ? { bookingId: existing.id, cancelledBy: actorUserId, reason: "Rescheduled by admin" }
      : undefined,
  });

  if (!bookingResult.success) {
    return bookingResult.code
      ? { error: bookingResult.error, code: bookingResult.code }
      : { error: bookingResult.error };
  }

  await dbAdmin.insert(applicationAuditLogs).values({
    applicationId,
    actorUserId,
    action: "interview_scheduled_manually",
    details: {
      interviewer_id: interviewer.id,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      was_reschedule: currentStatus === "interview_scheduled",
    },
    orgId,
  });

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEWER_ASSIGNED, {
    applicationId,
    interviewerId: interviewer.id,
    manual: true,
  });

  return { success: true, bookingId: bookingResult.data.bookingId };
}
