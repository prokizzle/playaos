"use server";

import { eq, sql } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { sendBrevoEvent } from "@/lib/analytics/destinations/brevo";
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
import { db } from "@/lib/drizzle";
import {
  applicationAuditLogs,
  applications,
  interviewers,
  memberCampYears,
  profiles,
} from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { ApplicationStatusEmail } from "@/lib/email/templates/application-status";
import { InterviewerAssignedEmail } from "@/lib/email/templates/interviewer-assigned";
import { logError } from "@/lib/errors/logger";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { getProfileById } from "@/lib/queries";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const BOOKING_BASE_URL = `${getAppUrl()}/book/interview`;
const GIVEBUTTER_LINK = process.env.NEXT_PUBLIC_GIVEBUTTER_URL || "https://givebutter.com/wafflesandhouse";
const MEMBER_PAY_DUES_LINK = `${getAppUrl()}/member/pay-dues`;
const CAMP_CAPACITY = parseInt(process.env.CAMP_CAPACITY || "0", 10); // 0 = no limit

interface ApplicationFilters {
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

export async function getApprovedCount() {
  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  const { count } = await supabase
    .from("applications")
    .select("*", { count: "exact", head: true })
    .eq("year", currentYear)
    .eq("status", "approved");

  return count || 0;
}

export async function checkCapacity(): Promise<{ atCapacity: boolean; current: number; limit: number }> {
  if (CAMP_CAPACITY <= 0) {
    return { atCapacity: false, current: 0, limit: 0 };
  }

  const current = await getApprovedCount();
  return {
    atCapacity: current >= CAMP_CAPACITY,
    current,
    limit: CAMP_CAPACITY,
  };
}

export async function getApplications(statusOrFilters?: string | ApplicationFilters) {
  // Use service client to bypass RLS for admin view
  const supabase = createServiceClient();

  // Normalize filters
  const filters: ApplicationFilters =
    typeof statusOrFilters === "string" ? { status: statusOrFilters } : statusOrFilters || {};

  let query = supabase
    .from("applications")
    .select(
      `
      *,
      profile:profiles!applications_user_id_fkey(id, name, email, phone),
      referred_by:profiles!applications_referred_by_user_id_fkey(id, name)
    `,
    )
    .eq("year", new Date().getFullYear())
    .order("created_at", { ascending: false });

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  // Virgin burner filter (first-time Burning Man attendees)
  if (filters.virginBurner !== undefined) {
    query = query.eq("burning_man_before", !filters.virginBurner);
  }

  // Referral filter
  if (filters.hasReferral !== undefined) {
    if (filters.hasReferral) {
      query = query.not("referred_by_user_id", "is", null);
    } else {
      query = query.is("referred_by_user_id", null);
    }
  }

  const { data, error } = await query;

  if (error) {
    logError(error, { action: "getApplications" });
    return [];
  }

  // Client-side search filter (for name/email - Supabase doesn't support ilike on joined tables well)
  if (filters.search && data) {
    const searchLower = filters.search.toLowerCase();
    return data.filter((app) => {
      const profile = app.profile as { name?: string; email?: string } | null;
      return profile?.name?.toLowerCase().includes(searchLower) || profile?.email?.toLowerCase().includes(searchLower);
    });
  }

  return data;
}

export async function sendInterviewInvite(applicationId: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  const INBOUND_DOMAIN = process.env.RESEND_INBOUND_DOMAIN || "inbound.wafflecamp.com";
  let interviewerId: string | null = null;

  let txResult: {
    userId: string;
    profileName: string | null;
    profileEmail: string | null;
    assignedInterviewerId: string | null;
    bookingUrl: string | null;
    isManualScheduling: boolean;
    emailReplyTo: string | null;
  };
  try {
    txResult = await db.transaction(async (tx) => {
      const [application] = await tx
        .select({
          userId: applications.userId,
          status: applications.status,
          assignedInterviewerId: applications.assignedInterviewerId,
        })
        .from(applications)
        .where(eq(applications.id, applicationId));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      const canInvite = canSendInterviewInvite(currentStatus);
      if (!canInvite.allowed) throw new Error(canInvite.reason ?? "Cannot send interview invite");
      assertValidTransition(currentStatus, "invite_sent");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(eq(profiles.id, application.userId));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "invite_sent");

      // Get next interviewer if not already assigned (inside tx for consistency)
      interviewerId = application.assignedInterviewerId;
      if (!interviewerId) {
        const [result] = await tx.execute<{ interviewer_id: string }>(
          sql`SELECT get_next_interviewer() AS interviewer_id`,
        );
        interviewerId = result?.interviewer_id ?? null;
      }

      let bookingUrl: string | null = `${BOOKING_BASE_URL}?applicationId=${applicationId}`;
      let isManualScheduling = false;
      let emailReplyTo: string | null = null;
      if (interviewerId) {
        const [interviewer] = await tx
          .select({
            schedulingType: interviewers.schedulingType,
            externalSchedulingUrl: interviewers.externalSchedulingUrl,
          })
          .from(interviewers)
          .where(eq(interviewers.id, interviewerId));

        if (interviewer?.schedulingType === "external" && interviewer.externalSchedulingUrl) {
          bookingUrl = interviewer.externalSchedulingUrl;
        } else if (interviewer?.schedulingType === "manual") {
          isManualScheduling = true;
          bookingUrl = null;
          emailReplyTo = `reply-${applicationId}@${INBOUND_DOMAIN}`;
        }
      }

      await tx
        .update(applications)
        .set({
          status: "invite_sent",
          reviewedAt: new Date().toISOString(),
          assignedInterviewerId: interviewerId,
        })
        .where(eq(applications.id, applicationId));

      await tx.update(profiles).set({ status: "invite_sent" }).where(eq(profiles.id, application.userId));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("invite_sent", "invite_sent");

      if (user) {
        await tx.insert(applicationAuditLogs).values({
          applicationId,
          actorUserId: user.id,
          action: "interview_invite_sent",
          details: {
            auto_assigned_interviewer_id: interviewerId,
            booking_url: bookingUrl,
            is_manual_scheduling: isManualScheduling,
            reply_to: emailReplyTo,
          },
        });
      }

      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(eq(profiles.id, application.userId));

      return {
        userId: application.userId,
        profileName: profile?.name ?? null,
        profileEmail: profile?.email ?? null,
        assignedInterviewerId: interviewerId,
        bookingUrl,
        isManualScheduling,
        emailReplyTo,
      };
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }

  const bookingUrl = txResult.bookingUrl ?? undefined;
  const isManualScheduling = txResult.isManualScheduling;
  const emailReplyTo = txResult.emailReplyTo ?? undefined;

  // Side effects after tx
  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Applicant";
    const inviteTemplateId = isManualScheduling ? "application_status_invite_manual" : "application_status_invite";
    const inviteVars: Record<string, string> = { firstName };
    if (bookingUrl) inviteVars.interviewLink = bookingUrl;
    const inviteProps = await getEmailSendProps(inviteTemplateId, inviteVars, {
      defaultSubject: "Let's Chat! Interview Invite for Waffles & House",
    });
    await sendEmail({
      to: txResult.profileEmail,
      subject: inviteProps.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "invite_sent",
        interviewLink: bookingUrl,
        replyToSchedule: isManualScheduling,
        content: inviteProps.templateContent,
        baseContent: inviteProps.baseContent,
      }),
      memberId: txResult.userId,
      emailType: "interview_invite",
      replyTo: emailReplyTo,
    });

    sendPush({
      userIds: [txResult.userId],
      title: "Interview Invitation",
      body: "Schedule your Waffles & House interview",
      category: "interview_invite",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  invalidate.adminApplications();
  if (user?.id) {
    track(user.id, EVENTS.INTERVIEW_INVITE_SENT, { applicationId });
  }
  return { success: true };
}

export async function approveApplication(applicationId: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const currentYear = new Date().getFullYear();

  // All reads + mutations in a single transaction to prevent TOCTOU races
  let txResult: { userId: string; profileName: string | null; profileEmail: string | null };
  try {
    txResult = await db.transaction(async (tx) => {
      // Read application inside tx to prevent stale state
      const [application] = await tx
        .select({
          userId: applications.userId,
          agreesToPrinciples: applications.agreesToPrinciples,
          status: applications.status,
        })
        .from(applications)
        .where(eq(applications.id, applicationId));

      if (!application) throw new Error("Application not found");

      // Contract: Validate approval is allowed
      const currentStatus = application.status as ApplicationStatus;
      const approval = canApprove(currentStatus, application.agreesToPrinciples);
      if (!approval.allowed) throw new Error(`Cannot approve: ${approval.reason}`);
      assertValidTransition(currentStatus, "approved");

      // Contract: Validate profile status transition
      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(eq(profiles.id, application.userId));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "approved");

      // Lock-aware capacity check: FOR UPDATE locks approved rows so concurrent
      // approvals serialize — the second tx waits and sees the updated count
      if (CAMP_CAPACITY > 0) {
        // Lock approved rows to serialize concurrent approvals, then count
        const [{ count }] = await tx.execute<{ count: number }>(sql`
          WITH locked AS (
            SELECT id FROM applications
            WHERE year = ${currentYear} AND status = 'approved'
            FOR UPDATE
          )
          SELECT COUNT(*)::int AS count FROM locked
        `);
        if (count >= CAMP_CAPACITY) {
          throw new Error(`CAPACITY:Camp is at capacity (${count}/${CAMP_CAPACITY}). Consider waitlisting instead.`);
        }
      }

      // Atomic: application + profile + audit log
      await tx
        .update(applications)
        .set({
          status: "approved",
          decision: "approved",
          decisionMadeByUserId: user.id,
          decisionMadeAt: new Date().toISOString(),
        })
        .where(eq(applications.id, applicationId));

      await tx.update(profiles).set({ status: "approved", role: "member" }).where(eq(profiles.id, application.userId));

      // Create member_camp_years row so newly approved member passes attendance gate
      await tx
        .insert(memberCampYears)
        .values({ userId: application.userId, year: currentYear })
        .onConflictDoNothing({ target: [memberCampYears.userId, memberCampYears.year] });

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("approved", "approved");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId: user.id,
        action: "approved",
        details: { payment_link: GIVEBUTTER_LINK },
      });

      // Read profile name/email for post-tx side effects
      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(eq(profiles.id, application.userId));

      return { userId: application.userId, profileName: profile?.name ?? null, profileEmail: profile?.email ?? null };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    // Distinguish capacity error (return capacityReached flag)
    if (message.startsWith("CAPACITY:")) {
      return { error: message.slice("CAPACITY:".length), capacityReached: true };
    }
    return { error: message };
  }

  // Side effects after tx commits
  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Camper";
    const approvedProps = await getEmailSendProps(
      "application_status_approved",
      { firstName, paymentLink: MEMBER_PAY_DUES_LINK },
      { defaultSubject: "WELCOME HOME! You're officially invited to Waffles & House! 🎉" },
    );
    await sendEmail({
      to: txResult.profileEmail,
      subject: approvedProps.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "approved",
        paymentLink: MEMBER_PAY_DUES_LINK,
        content: approvedProps.templateContent,
        baseContent: approvedProps.baseContent,
      }),
      memberId: txResult.userId,
      emailType: "application_approved",
    });

    sendPush({
      userIds: [txResult.userId],
      title: "Application Approved!",
      body: "Welcome to Waffles & House!",
      category: "application_approved",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  // Trigger onboarding drip in Brevo for the applicant
  if (txResult.profileEmail) {
    sendBrevoEvent(txResult.profileEmail, "member_approved");
  }

  invalidate.adminApplications();
  track(user.id, EVENTS.APPLICATION_APPROVED, { applicationId });
  return { success: true };
}

export async function rejectApplication(applicationId: string, reason: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  let txResult: { userId: string; profileName: string | null; profileEmail: string | null };
  try {
    txResult = await db.transaction(async (tx) => {
      const [application] = await tx
        .select({ userId: applications.userId, status: applications.status })
        .from(applications)
        .where(eq(applications.id, applicationId));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      assertValidTransition(currentStatus, "rejected");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(eq(profiles.id, application.userId));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "rejected");

      await tx
        .update(applications)
        .set({
          status: "rejected",
          decision: "rejected",
          rejectionReason: reason,
          decisionMadeByUserId: user.id,
          decisionMadeAt: new Date().toISOString(),
        })
        .where(eq(applications.id, applicationId));

      await tx.update(profiles).set({ status: "rejected" }).where(eq(profiles.id, application.userId));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("rejected", "rejected");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId: user.id,
        action: "rejected",
        details: { reason },
      });

      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(eq(profiles.id, application.userId));

      return { userId: application.userId, profileName: profile?.name ?? null, profileEmail: profile?.email ?? null };
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }

  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Applicant";
    const rejectedProps = await getEmailSendProps(
      "application_status_rejected",
      { firstName },
      {
        defaultSubject: "Update regarding your Waffles & House application",
      },
    );
    await sendEmail({
      to: txResult.profileEmail,
      subject: rejectedProps.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "rejected",
        content: rejectedProps.templateContent,
        baseContent: rejectedProps.baseContent,
      }),
      memberId: txResult.userId,
      emailType: "application_rejected",
    });

    sendPush({
      userIds: [txResult.userId],
      title: "Application Update",
      body: "Your application status has been updated",
      category: "application_rejected",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  invalidate.adminApplications();
  track(user.id, EVENTS.APPLICATION_REJECTED, { applicationId });
  return { success: true };
}

export async function waitlistApplication(applicationId: string, reason?: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  let txResult: { userId: string; profileName: string | null; profileEmail: string | null };
  try {
    txResult = await db.transaction(async (tx) => {
      const [application] = await tx
        .select({ userId: applications.userId, status: applications.status })
        .from(applications)
        .where(eq(applications.id, applicationId));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      assertValidTransition(currentStatus, "waitlisted");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(eq(profiles.id, application.userId));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "waitlisted");

      await tx
        .update(applications)
        .set({
          status: "waitlisted",
          decision: "waitlisted",
          decisionMadeByUserId: user.id,
          decisionMadeAt: new Date().toISOString(),
        })
        .where(eq(applications.id, applicationId));

      await tx.update(profiles).set({ status: "waitlisted" }).where(eq(profiles.id, application.userId));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("waitlisted", "waitlisted");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId: user.id,
        action: "waitlisted",
        details: reason ? { reason } : {},
      });

      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(eq(profiles.id, application.userId));

      return { userId: application.userId, profileName: profile?.name ?? null, profileEmail: profile?.email ?? null };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return { error: message };
  }

  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Applicant";
    const waitlistedProps = await getEmailSendProps(
      "application_status_waitlisted",
      { firstName },
      {
        defaultSubject: "You're on the Waffles & House waitlist",
      },
    );
    await sendEmail({
      to: txResult.profileEmail,
      subject: waitlistedProps.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "waitlisted",
        content: waitlistedProps.templateContent,
        baseContent: waitlistedProps.baseContent,
      }),
      memberId: txResult.userId,
      emailType: "application_waitlisted",
    });

    sendPush({
      userIds: [txResult.userId],
      title: "Application Update",
      body: "You've been added to the waitlist",
      category: "application_waitlisted",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  invalidate.adminApplications();
  track(user.id, EVENTS.APPLICATION_WAITLISTED, { applicationId });
  return { success: true };
}

export async function assignInterviewer(applicationId: string, interviewerId: string | null) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  const { error } = await supabase
    .from("applications")
    .update({
      assigned_interviewer_id: interviewerId,
    })
    .eq("id", applicationId);

  if (error) {
    return { error: error.message };
  }

  // Create audit log entry
  await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "interviewer_assigned",
    details: { interviewer_id: interviewerId },
  });

  // Send notification email to the assigned interviewer
  if (interviewerId) {
    const { data: interviewer } = await supabase
      .from("interviewers")
      .select("user_id")
      .eq("id", interviewerId)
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
        const interviewerProps = await getEmailSendProps(
          "interviewer_assigned",
          { interviewerFirstName, applicantName, applicationUrl },
          { defaultSubject: `Interview Assignment: ${applicantName}` },
        );
        await sendEmail({
          to: interviewerProfile.email,
          subject: interviewerProps.subject,
          react: InterviewerAssignedEmail({
            interviewerFirstName,
            applicantName,
            applicationUrl,
            content: interviewerProps.templateContent,
            baseContent: interviewerProps.baseContent,
          }),
          memberId: interviewer.user_id,
          emailType: "interviewer_assigned",
        });

        sendPush({
          userIds: [interviewer.user_id],
          title: "Interview Assignment",
          body: `You've been assigned to interview ${applicantName}`,
          category: "interviewer_assigned",
          data: { type: "application", id: applicationId },
        }).catch(pushNoop);
      }
    }
  }

  invalidate.adminApplications();
  track(user.id, EVENTS.INTERVIEWER_ASSIGNED, { applicationId, interviewerId });
  return { success: true };
}

export async function markInterviewComplete(applicationId: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  try {
    await db.transaction(async (tx) => {
      const [application] = await tx
        .select({ userId: applications.userId, status: applications.status })
        .from(applications)
        .where(eq(applications.id, applicationId));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      const canComplete = canMarkInterviewComplete(currentStatus);
      if (!canComplete.allowed) throw new Error(canComplete.reason ?? "Cannot mark interview complete");
      assertValidTransition(currentStatus, "interviewed");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(eq(profiles.id, application.userId));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "interviewed");

      await tx
        .update(applications)
        .set({ status: "interviewed", interviewedAt: new Date().toISOString() })
        .where(eq(applications.id, applicationId));

      await tx.update(profiles).set({ status: "interviewed" }).where(eq(profiles.id, application.userId));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("interviewed", "interviewed");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId: user.id,
        action: "interview_completed",
        details: {},
      });
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }

  invalidate.adminApplications();
  track(user.id, EVENTS.INTERVIEW_COMPLETED, { applicationId });
  return { success: true };
}

export async function addRedFlag(applicationId: string, flag: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  const { data: application } = await supabase
    .from("applications")
    .select("interview_red_flags")
    .eq("id", applicationId)
    .single();

  if (!application) {
    return { error: "Application not found" };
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
    return { error: error.message };
  }

  // Create audit log entry
  await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "red_flag_added",
    details: { flag },
  });

  invalidate.adminApplications();
  track(user.id, EVENTS.RED_FLAG_ADDED, { applicationId });
  return { success: true };
}

export async function getAdminUsers() {
  const supabase = createServiceClient();

  const { data: admins } = await supabase.from("profiles").select("id, name").eq("role", "admin").order("name");

  return admins || [];
}

export async function getInterviewerWorkload() {
  const supabase = createServiceClient();

  const { data: workload } = await supabase
    .from("interviewer_workload")
    .select("*")
    .order("pending_interviews", { ascending: true });

  return workload || [];
}

export async function addInterviewNote(applicationId: string, note: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  const { data: admin } = await getProfileById(supabase, user.id, "id, name");
  const adminProfile = admin as { id: string; name: string | null } | null;

  const { data: application } = await supabase
    .from("applications")
    .select("interviewer_notes")
    .eq("id", applicationId)
    .single();

  if (!application) {
    return { error: "Application not found" };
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
    return { error: error.message };
  }

  // Create audit log entry
  await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "note_added",
    details: { interviewer: adminProfile?.name || "Unknown" },
  });

  invalidate.adminApplications();
  track(user.id, EVENTS.INTERVIEW_NOTE_ADDED, { applicationId });
  return { success: true };
}
