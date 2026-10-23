import { syncSingleContact } from "@/app/(portal)/admin/contacts/actions";
import { getAppUrl } from "@/lib/app-url";
import { invalidate } from "@/lib/cache";
import {
  type ApplicationStatus,
  assertApplicationProfileSync,
  assertValidProfileTransition,
  assertValidTransition,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  type ProfileStatus,
} from "@/lib/contracts";
import { ActionError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { dispatchAdminNotification } from "@/lib/notifications/dispatcher";
import { getProfileById } from "@/lib/queries";
import { requireAdminProfile, restrictToEligibleReferrers } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";

import { getCampCapacity } from "./applications";

const GIVEBUTTER_LINK = process.env.NEXT_PUBLIC_GIVEBUTTER_URL || "https://givebutter.com/wafflesandhouse";
const MEMBER_PAY_DUES_LINK = `${getAppUrl()}/member/pay-dues`;

const BOOKING_BASE_URL = `${getAppUrl()}/book/interview`;

export async function sendInterviewInvite(applicationId: string, actorId: string): Promise<void> {
  const user = { id: actorId };

  const INBOUND_DOMAIN = process.env.RESEND_INBOUND_DOMAIN || "inbound.wafflecamp.com";
  const admin = createServiceClient();

  // Read application
  const { data: application, error: appError } = await admin
    .from("applications")
    .select("user_id, status, assigned_interviewer_id")
    .eq("id", applicationId)
    .single();

  if (appError || !application) throw new NotFoundError("Application");

  const currentStatus = application.status as ApplicationStatus;
  const canInvite = canSendInterviewInvite(currentStatus);
  if (!canInvite.allowed) throw new ActionError(canInvite.reason ?? "Cannot send interview invite", "VALIDATION");
  assertValidTransition(currentStatus, "invite_sent");

  const { data: currentProfile, error: profileReadError } = await admin
    .from("profiles")
    .select("status")
    .eq("id", application.user_id)
    .single();
  if (profileReadError) throw new Error(`Failed to read profile: ${profileReadError.message}`);
  assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "invite_sent");

  // Get next interviewer if not already assigned
  let interviewerId: string | null = application.assigned_interviewer_id;
  if (!interviewerId) {
    const { data: rpcResult, error: rpcError } = await admin.rpc("get_next_interviewer");
    if (rpcError) throw new Error(`Failed to get next interviewer: ${rpcError.message}`);
    interviewerId = rpcResult ?? null;
  }

  let bookingUrl: string | null = `${BOOKING_BASE_URL}?applicationId=${applicationId}`;
  let isManualScheduling = false;
  let emailReplyTo: string | null = null;
  if (interviewerId) {
    const { data: interviewer } = await admin
      .from("interviewers")
      .select("scheduling_type, external_scheduling_url")
      .eq("user_id", interviewerId)
      .single();

    if (interviewer?.scheduling_type === "external" && interviewer.external_scheduling_url) {
      bookingUrl = interviewer.external_scheduling_url;
    } else if (interviewer?.scheduling_type === "manual") {
      isManualScheduling = true;
      bookingUrl = null;
      emailReplyTo = `reply-${applicationId}@${INBOUND_DOMAIN}`;
    }
  }

  // Read the applicant's contact info up front: the invite email must be
  // confirmed sent BEFORE we mark the application invite_sent, so a failed
  // send can never leave a status of invite_sent with no email out.
  const { data: profile, error: profileEmailError } = await admin
    .from("profiles")
    .select("name, email")
    .eq("id", application.user_id)
    .single();
  if (profileEmailError) {
    throw new Error(`Failed to read profile: ${profileEmailError.message}`);
  }
  if (!profile?.email) {
    throw new ActionError("Applicant has no email on file; can't send an interview invite.", "VALIDATION");
  }

  // Send the invite email first. dispatchAdminNotification throws if the
  // applicant invite email fails, so the status updates below never run on a
  // failed send.
  await dispatchAdminNotification({
    type: "application_interview_invite",
    payload: {
      actorUserId: user.id,
      applicationId,
      userId: application.user_id,
      profileEmail: profile.email,
      profileName: profile.name ?? null,
      bookingUrl: bookingUrl ?? undefined,
      isManualScheduling,
      emailReplyTo: emailReplyTo ?? undefined,
    },
  });

  // Email sent — now advance application + profile status and audit.
  const { error: e1 } = await admin
    .from("applications")
    .update({
      status: "invite_sent",
      reviewed_at: new Date().toISOString(),
      assigned_interviewer_id: interviewerId,
    })
    .eq("id", applicationId);
  if (e1) throw new Error(`Failed to update application: ${e1.message}`);

  const { error: e2 } = await admin.from("profiles").update({ status: "invite_sent" }).eq("id", application.user_id);
  if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("invite_sent", "invite_sent");

  const { error: e3 } = await admin.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "interview_invite_sent",
    details: {
      auto_assigned_interviewer_id: interviewerId,
      booking_url: bookingUrl,
      is_manual_scheduling: isManualScheduling,
      reply_to: emailReplyTo,
    },
  });
  if (e3) throw new Error(`Failed to insert audit log: ${e3.message}`);
}

export async function rejectApplication(applicationId: string, reason: string, actorId: string): Promise<void> {
  const user = { id: actorId };

  const admin = createServiceClient();

  const { data: application, error: appError } = await admin
    .from("applications")
    .select("user_id, status")
    .eq("id", applicationId)
    .single();

  if (appError || !application) throw new NotFoundError("Application");

  const currentStatus = application.status as ApplicationStatus;
  assertValidTransition(currentStatus, "rejected");

  const { data: currentProfile, error: profileReadError } = await admin
    .from("profiles")
    .select("status")
    .eq("id", application.user_id)
    .single();
  if (profileReadError) throw new Error(`Failed to read profile: ${profileReadError.message}`);
  assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "rejected");

  const { error: e1 } = await admin
    .from("applications")
    .update({
      status: "rejected",
      decision: "rejected",
      rejection_reason: reason,
      decision_made_by_user_id: user.id,
      decision_made_at: new Date().toISOString(),
    })
    .eq("id", applicationId);
  if (e1) throw new Error(`Failed to update application: ${e1.message}`);

  const { error: e2 } = await admin.from("profiles").update({ status: "rejected" }).eq("id", application.user_id);
  if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("rejected", "rejected");

  const { error: e3 } = await admin.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "rejected",
    details: { reason },
  });
  if (e3) throw new Error(`Failed to insert audit log: ${e3.message}`);

  const { data: profile } = await admin.from("profiles").select("name, email").eq("id", application.user_id).single();

  const txResult = {
    userId: application.user_id,
    profileName: profile?.name ?? null,
    profileEmail: profile?.email ?? null,
  };

  await dispatchAdminNotification({
    type: "application_rejected",
    payload: {
      actorUserId: user.id,
      applicationId,
      userId: txResult.userId,
      profileEmail: txResult.profileEmail,
      profileName: txResult.profileName,
    },
  });
}

export async function waitlistApplication(
  applicationId: string,
  reason: string | undefined,
  actorId: string,
): Promise<void> {
  const user = { id: actorId };

  const admin = createServiceClient();

  const { data: application, error: appError } = await admin
    .from("applications")
    .select("user_id, status")
    .eq("id", applicationId)
    .single();

  if (appError || !application) throw new NotFoundError("Application");

  const currentStatus = application.status as ApplicationStatus;
  assertValidTransition(currentStatus, "waitlisted");

  const { data: currentProfile, error: profileReadError } = await admin
    .from("profiles")
    .select("status")
    .eq("id", application.user_id)
    .single();
  if (profileReadError) throw new Error(`Failed to read profile: ${profileReadError.message}`);
  assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "waitlisted");

  const { error: e1 } = await admin
    .from("applications")
    .update({
      status: "waitlisted",
      decision: "waitlisted",
      decision_made_by_user_id: user.id,
      decision_made_at: new Date().toISOString(),
    })
    .eq("id", applicationId);
  if (e1) throw new Error(`Failed to update application: ${e1.message}`);

  const { error: e2 } = await admin.from("profiles").update({ status: "waitlisted" }).eq("id", application.user_id);
  if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("waitlisted", "waitlisted");

  const { error: e3 } = await admin.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "waitlisted",
    details: reason ? { reason } : {},
  });
  if (e3) throw new Error(`Failed to insert audit log: ${e3.message}`);

  const { data: profile } = await admin.from("profiles").select("name, email").eq("id", application.user_id).single();

  const txResult = {
    userId: application.user_id,
    profileName: profile?.name ?? null,
    profileEmail: profile?.email ?? null,
  };

  await dispatchAdminNotification({
    type: "application_waitlisted",
    payload: {
      actorUserId: user.id,
      applicationId,
      userId: txResult.userId,
      profileEmail: txResult.profileEmail,
      profileName: txResult.profileName,
    },
  });
}

export async function assignInterviewer(
  applicationId: string,
  interviewerId: string | null,
  actorId: string,
): Promise<void> {
  const user = { id: actorId };
  const supabase = createServiceClient();

  // Fetch current interviewer before updating so the audit log captures the change
  const { data: current, error: fetchError } = await supabase
    .from("applications")
    .select("assigned_interviewer_id, user_id")
    .eq("id", applicationId)
    .single();

  if (fetchError) {
    throw new ActionError(fetchError.message, "DATABASE");
  }

  const previousInterviewerId = current.assigned_interviewer_id;

  // Skip no-op updates
  if (previousInterviewerId === interviewerId) {
    return;
  }

  // If the interviewer CHANGED (not first assignment), a genuinely BOOKED
  // interview must be unwound so the applicant rebooks with the new
  // interviewer. Reassigning a not-yet-booked applicant must NOT change
  // status — assigning an interviewer is step 1; "Send Invite" is step 2.
  if (previousInterviewerId && interviewerId && previousInterviewerId !== interviewerId) {
    const { data: confirmedBookings, error: bookingReadError } = await supabase
      .from("interview_bookings")
      .select("id")
      .eq("application_id", applicationId)
      .eq("status", "confirmed");
    if (bookingReadError) {
      throw new ActionError(`Failed to read existing bookings: ${bookingReadError.message}`, "DATABASE");
    }

    if (confirmedBookings && confirmedBookings.length > 0 && current.user_id) {
      // Send the re-invite FIRST (with the new interviewer's booking link).
      // dispatchAdminNotification throws if the email is missing/fails, so the
      // booking cancel + status revert below never run on a failed send — the
      // applicant is never left invite_sent/un-booked without an email.
      const INBOUND_DOMAIN = process.env.RESEND_INBOUND_DOMAIN || "inbound.wafflecamp.com";
      let bookingUrl: string | null = `${BOOKING_BASE_URL}?applicationId=${applicationId}`;
      let isManualScheduling = false;
      let emailReplyTo: string | null = null;
      const { data: newInterviewer } = await supabase
        .from("interviewers")
        .select("scheduling_type, external_scheduling_url")
        .eq("user_id", interviewerId)
        .single();
      if (newInterviewer?.scheduling_type === "external" && newInterviewer.external_scheduling_url) {
        bookingUrl = newInterviewer.external_scheduling_url;
      } else if (newInterviewer?.scheduling_type === "manual") {
        isManualScheduling = true;
        bookingUrl = null;
        emailReplyTo = `reply-${applicationId}@${INBOUND_DOMAIN}`;
      }

      const { data: applicantProfile, error: applicantProfileError } = await supabase
        .from("profiles")
        .select("name, email")
        .eq("id", current.user_id)
        .single();
      if (applicantProfileError) {
        throw new ActionError(`Failed to read applicant profile: ${applicantProfileError.message}`, "DATABASE");
      }
      if (!applicantProfile?.email) {
        throw new ActionError("Applicant has no email on file; can't re-send the interview invite.", "VALIDATION");
      }

      await dispatchAdminNotification({
        type: "application_interview_invite",
        payload: {
          actorUserId: user.id,
          applicationId,
          userId: current.user_id,
          profileEmail: applicantProfile.email,
          profileName: applicantProfile.name ?? null,
          bookingUrl: bookingUrl ?? undefined,
          isManualScheduling,
          emailReplyTo: emailReplyTo ?? undefined,
        },
      });

      // Email confirmed sent — now cancel the old booking + revert status.
      const { error: cancelError } = await supabase
        .from("interview_bookings")
        .update({
          status: "cancelled",
          cancelled_at: new Date().toISOString(),
          cancelled_by: user.id,
          cancellation_reason: "Interviewer reassigned",
        })
        .eq("application_id", applicationId)
        .eq("status", "confirmed");
      if (cancelError) {
        throw new ActionError(`Failed to cancel existing booking: ${cancelError.message}`, "DATABASE");
      }

      const { error: revertError } = await supabase
        .from("applications")
        .update({ status: "invite_sent", interview_scheduled_at: null })
        .eq("id", applicationId);
      if (revertError) {
        throw new ActionError(`Failed to revert application status: ${revertError.message}`, "DATABASE");
      }

      const { error: profileError } = await supabase
        .from("profiles")
        .update({ status: "invite_sent" })
        .eq("id", current.user_id);
      if (profileError) {
        throw new ActionError(`Failed to revert profile status: ${profileError.message}`, "DATABASE");
      }
    }
  }

  // Persist the interviewer assignment LAST — only after any rebook unwind
  // (re-invite email + booking cancel + status revert) succeeded. If that
  // unwind throws, the interviewer is left unchanged so the action is safely
  // retryable (no stuck "new interviewer assigned but old booking intact").
  const { error: assignError } = await supabase
    .from("applications")
    .update({ assigned_interviewer_id: interviewerId })
    .eq("id", applicationId);
  if (assignError) {
    throw new ActionError(assignError.message, "DATABASE");
  }

  // Determine audit action based on old/new state
  const auditAction = !interviewerId
    ? "interviewer_unassigned"
    : previousInterviewerId
      ? "interviewer_changed"
      : "interviewer_assigned";

  const { error: auditError } = await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: auditAction,
    details: {
      interviewer_id: interviewerId,
      ...(previousInterviewerId && { previous_interviewer_id: previousInterviewerId }),
    },
  });
  if (auditError) throw new Error(`Failed to insert audit log: ${auditError.message}`);

  // Send notification email to the assigned interviewer
  if (interviewerId) {
    const { data: interviewer } = await supabase
      .from("interviewers")
      .select("user_id")
      .eq("user_id", interviewerId)
      .single();

    if (interviewer?.user_id) {
      const { data: interviewerProfile } = await supabase
        .from("profiles")
        .select("name, email")
        .eq("id", interviewer.user_id)
        .single();

      // Get applicant name from the application
      const { data: application } = await supabase
        .from("applications")
        .select("profile:profiles!applications_user_id_fkey(name)")
        .eq("id", applicationId)
        .single();

      const applicantProfile = application?.profile as { name?: string } | null;
      const applicantName = applicantProfile?.name || "an applicant";
      const applicationUrl = `${process.env.NEXT_PUBLIC_APP_URL}/admin/applications/${applicationId}`;

      if (interviewerProfile?.email) {
        const interviewerFirstName = interviewerProfile.name?.split(" ")[0] || "Interviewer";
        await dispatchAdminNotification({
          type: "interviewer_assigned",
          payload: {
            applicationId,
            interviewerUserId: interviewer.user_id,
            interviewerEmail: interviewerProfile.email,
            interviewerFirstName,
            applicantName,
            applicationUrl,
          },
        });
      }
    }
  }
}

export async function markInterviewComplete(applicationId: string, actorId: string): Promise<void> {
  const user = { id: actorId };

  const admin = createServiceClient();

  const { data: application, error: appError } = await admin
    .from("applications")
    .select("user_id, status")
    .eq("id", applicationId)
    .single();

  if (appError || !application) throw new NotFoundError("Application");

  const currentStatus = application.status as ApplicationStatus;
  const canComplete = canMarkInterviewComplete(currentStatus);
  if (!canComplete.allowed) throw new ActionError(canComplete.reason ?? "Cannot mark interview complete", "VALIDATION");
  assertValidTransition(currentStatus, "interviewed");

  const { data: currentProfile, error: profileReadError } = await admin
    .from("profiles")
    .select("status")
    .eq("id", application.user_id)
    .single();
  if (profileReadError) throw new Error(`Failed to read profile: ${profileReadError.message}`);
  assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "interviewed");

  const { error: e1 } = await admin
    .from("applications")
    .update({ status: "interviewed", interviewed_at: new Date().toISOString() })
    .eq("id", applicationId);
  if (e1) throw new Error(`Failed to update application: ${e1.message}`);

  const { error: e2 } = await admin.from("profiles").update({ status: "interviewed" }).eq("id", application.user_id);
  if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("interviewed", "interviewed");

  const { error: e3 } = await admin.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "interview_completed",
    details: {},
  });
  if (e3) throw new Error(`Failed to insert audit log: ${e3.message}`);
}

export async function addRedFlag(applicationId: string, flag: string, actorId: string): Promise<void> {
  const user = { id: actorId };
  const supabase = createServiceClient();

  const { data: application } = await supabase
    .from("applications")
    .select("interview_red_flags")
    .eq("id", applicationId)
    .single();

  if (!application) {
    throw new NotFoundError("Application");
  }

  const existingFlags = (application.interview_red_flags as Record<string, unknown>[]) || [];
  const newFlag = {
    flag,
    logged_by: user.id,
    logged_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("applications")
    .update({
      interview_red_flags: [...existingFlags, newFlag] as unknown as import("@/types/database").Json,
    })
    .eq("id", applicationId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  // Create audit log entry
  const { error: auditError } = await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "red_flag_added",
    details: { flag },
  });
  if (auditError) throw new Error(`Failed to insert audit log: ${auditError.message}`);
}

export async function scheduleManualInterview(
  applicationId: string,
  scheduledAt: string,
  actorId: string,
): Promise<void> {
  const user = { id: actorId };

  const admin = createServiceClient();

  const { data: application, error: appError } = await admin
    .from("applications")
    .select("user_id, status")
    .eq("id", applicationId)
    .single();

  if (appError || !application) throw new NotFoundError("Application");

  const currentStatus = application.status as ApplicationStatus;
  assertValidTransition(currentStatus, "interview_scheduled");

  const { data: currentProfile, error: profileReadError } = await admin
    .from("profiles")
    .select("status")
    .eq("id", application.user_id)
    .single();
  if (profileReadError) throw new Error(`Failed to read profile: ${profileReadError.message}`);
  assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "interview_scheduled");

  const { error: e1 } = await admin
    .from("applications")
    .update({ interview_scheduled_at: scheduledAt, status: "interview_scheduled" })
    .eq("id", applicationId);
  if (e1) throw new Error(`Failed to update application: ${e1.message}`);

  const { error: e2 } = await admin
    .from("profiles")
    .update({ status: "interview_scheduled" })
    .eq("id", application.user_id);
  if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("interview_scheduled", "interview_scheduled");

  const { error: e3 } = await admin.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "interview_scheduled",
    details: { scheduled_at: scheduledAt, method: "manual" },
  });
  if (e3) throw new Error(`Failed to insert audit log: ${e3.message}`);
}

export async function addInterviewNote(applicationId: string, note: string, actorId: string): Promise<void> {
  const user = { id: actorId };
  const supabase = createServiceClient();

  const { data: admin } = await getProfileById(supabase, user.id, "id, name");
  const adminProfile = admin as { id: string; name: string | null } | null;

  const { data: application } = await supabase
    .from("applications")
    .select("interviewer_notes")
    .eq("id", applicationId)
    .single();

  if (!application) {
    throw new NotFoundError("Application");
  }

  const existingNotes = (application.interviewer_notes as Record<string, unknown>[]) || [];
  const newNote = {
    interviewer: adminProfile?.name || "Unknown",
    date: new Date().toISOString(),
    note,
  };

  const { error } = await supabase
    .from("applications")
    .update({
      interviewer_notes: [...existingNotes, newNote] as unknown as import("@/types/database").Json,
    })
    .eq("id", applicationId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  // Create audit log entry
  const { error: auditError } = await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "note_added",
    details: { interviewer: adminProfile?.name || "Unknown" },
  });
  if (auditError) throw new Error(`Failed to insert audit log: ${auditError.message}`);
}

export async function updateApplicationReferrer(
  applicationId: string,
  referrerUserId: string | null,
  actorId: string,
): Promise<void> {
  const user = { id: actorId };
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);

  const { data: application, error: fetchError } = await supabase
    .from("applications")
    .select("id, user_id, referred_by_user_id")
    .eq("id", applicationId)
    .single();

  if (fetchError || !application) {
    throw new NotFoundError("Application");
  }

  if (application.referred_by_user_id === referrerUserId) {
    return;
  }

  if (referrerUserId) {
    if (referrerUserId === application.user_id) {
      throw new ValidationError("An applicant cannot refer themselves");
    }

    // Enforce eligibility on the write, not just in the picker — a server
    // action is a public endpoint, so filtering the candidate list only
    // stops the honest path.
    const { data: referrer, error: referrerError } = await restrictToEligibleReferrers(
      supabase.from("profiles").select("id").eq("id", referrerUserId),
    ).maybeSingle();

    if (referrerError) {
      throw new ActionError(referrerError.message, "DATABASE");
    }
    if (!referrer) {
      throw new ValidationError("That person can't be set as a referrer");
    }
  }

  const { error: updateError } = await supabase
    .from("applications")
    .update({ referred_by_user_id: referrerUserId })
    .eq("id", applicationId);

  if (updateError) {
    throw new ActionError(updateError.message, "DATABASE");
  }

  // Keep member profile editor in sync — both columns represent the same
  // referral, so they must not diverge. There is no transaction across the
  // two updates, so a profile failure compensates by restoring the previous
  // application value; the client's optimistic rollback then matches the DB.
  if (application.user_id) {
    const { error: profileError } = await supabase
      .from("profiles")
      .update({ referred_by_user_id: referrerUserId })
      .eq("id", application.user_id);

    if (profileError) {
      logError(profileError, {
        action: "updateApplicationReferrer.syncProfile",
        extra: { applicationId, userId: application.user_id },
      });

      const { error: revertError } = await supabase
        .from("applications")
        .update({ referred_by_user_id: application.referred_by_user_id })
        .eq("id", applicationId);

      // The application row was written and then (usually) written back, so
      // a concurrent read could have cached the intermediate value either
      // way. Invalidate on both outcomes before reporting the failure.

      invalidate.adminApplications();

      if (revertError) {
        // Both writes failed — the two columns now disagree and only an
        // operator can reconcile them, so say so precisely.
        logError(revertError, {
          action: "updateApplicationReferrer.revert",
          extra: { applicationId, userId: application.user_id },
        });
        throw new ActionError(
          "Referrer saved on the application but not the member profile, and the rollback failed. The two records now disagree.",
          "DATABASE",
        );
      }

      throw new ActionError("Could not sync the member profile — the referrer was not changed.", "DATABASE");
    }
  }
}

export async function approveApplication(applicationId: string, actorId: string): Promise<void> {
  const user = { id: actorId };

  const currentYear = new Date().getFullYear();
  const admin = createServiceClient();

  // Read application — include the answers we propagate to member_camp_years
  // so the applicant's stated preferences don't get silently dropped on
  // conversion (see backfill migration 00286 for the historical fix).
  const { data: application, error: appError } = await admin
    .from("applications")
    .select("user_id, agrees_to_principles, status, ticket_status, build_available, strike_available")
    .eq("id", applicationId)
    .single();

  if (appError || !application) throw new NotFoundError("Application");

  // Contract: Validate approval is allowed
  const currentStatus = application.status as ApplicationStatus;
  const approval = canApprove(currentStatus, application.agrees_to_principles);
  if (!approval.allowed) throw new ActionError(`Cannot approve: ${approval.reason}`, "VALIDATION");
  assertValidTransition(currentStatus, "approved");

  // Contract: Validate profile status transition
  const { data: currentProfile, error: profileReadError } = await admin
    .from("profiles")
    .select("status")
    .eq("id", application.user_id)
    .single();
  if (profileReadError) throw new Error(`Failed to read profile: ${profileReadError.message}`);
  assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "active");

  // Capacity check using count query. The cap is read at call time so a
  // module-level env read can't drift from the facade's capacity read.
  const campCapacity = getCampCapacity();
  if (campCapacity > 0) {
    const { count, error: countError } = await admin
      .from("applications")
      .select("*", { count: "exact", head: true })
      .eq("year", currentYear)
      .eq("status", "approved");
    if (countError) throw new Error(`Failed to check capacity: ${countError.message}`);
    const approvedCount = count ?? 0;
    if (approvedCount >= campCapacity) {
      throw new ActionError(
        `Camp is at capacity (${approvedCount}/${campCapacity}). Consider waitlisting instead.`,
        "CONFLICT",
      );
    }
  }

  // Update application
  const { error: e1 } = await admin
    .from("applications")
    .update({
      status: "approved",
      decision: "approved",
      decision_made_by_user_id: user.id,
      decision_made_at: new Date().toISOString(),
    })
    .eq("id", applicationId);
  if (e1) throw new Error(`Failed to update application: ${e1.message}`);

  const { error: e2 } = await admin
    .from("profiles")
    .update({ status: "active", role: "member" })
    .eq("id", application.user_id);
  if (e2) throw new Error(`Failed to update profile: ${e2.message}`);

  // Create member_camp_years row so newly approved member passes attendance gate.
  // Also copy preferences answered on the application — applications.ticket_status
  // is TEXT ('have_ticket' | 'looking'); member_camp_years.ticket_status is an
  // enum ('have_ticket' | 'need_ticket' | ...). 'looking' maps to 'need_ticket'.
  const ticketStatus: "have_ticket" | "need_ticket" | null =
    application.ticket_status === "have_ticket"
      ? "have_ticket"
      : application.ticket_status === "looking"
        ? "need_ticket"
        : null;

  // Conservative copy: preserve any pre-existing mcy values (e.g. from a
  // prior approval attempt or member self-edit) and only fill in fields
  // that are currently NULL. Mirrors the COALESCE pattern in the 00286
  // backfill migration.
  const { data: existingCy, error: cyReadError } = await admin
    .from("member_camp_years")
    .select("ticket_status, is_build_week, is_strike")
    .eq("user_id", application.user_id)
    .eq("year", currentYear)
    .maybeSingle();
  if (cyReadError) throw new Error(`Failed to read member_camp_years: ${cyReadError.message}`);

  const { error: e3 } = await admin.from("member_camp_years").upsert(
    {
      user_id: application.user_id,
      year: currentYear,
      ticket_status: existingCy?.ticket_status ?? ticketStatus,
      is_build_week: existingCy?.is_build_week ?? application.build_available,
      is_strike: existingCy?.is_strike ?? application.strike_available,
    },
    { onConflict: "user_id,year" },
  );
  if (e3) throw new Error(`Failed to insert member_camp_years: ${e3.message}`);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("approved", "active");

  const { error: e4 } = await admin.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "approved",
    details: { payment_link: GIVEBUTTER_LINK },
  });
  if (e4) throw new Error(`Failed to insert audit log: ${e4.message}`);

  // Read profile name/email for post-commit side effects
  const { data: profile } = await admin.from("profiles").select("name, email").eq("id", application.user_id).single();

  const txResult = {
    userId: application.user_id,
    profileName: profile?.name ?? null,
    profileEmail: profile?.email ?? null,
  };

  // Side effects after tx commits
  await dispatchAdminNotification({
    type: "application_approved",
    payload: {
      actorUserId: user.id,
      applicationId,
      userId: txResult.userId,
      profileEmail: txResult.profileEmail,
      profileName: txResult.profileName,
      paymentLink: MEMBER_PAY_DUES_LINK,
    },
  });

  // Auto-sync to Google Contacts — must be awaited (not fire-and-forget)
  // because syncSingleContact uses cookies() which requires active request context
  try {
    await syncSingleContact(txResult.userId);
  } catch (syncErr) {
    logError(syncErr, {
      action: "approveApplication.autoSyncContact",
      extra: { profileId: txResult.userId },
    });
  }
}
