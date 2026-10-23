"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { AuthError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { type ApplicationCapacity, getPlayaos } from "@/lib/playaos";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";

interface ApplicationFilters {
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

/**
 * Capacity badge read (PLA-1328). Delegates to the `applications` facade: the
 * legacy half runs the count against `CAMP_CAPACITY`, the playaos half calls
 * `GET /admin/applications/capacity`.
 */
export async function checkCapacity(): Promise<ApplicationCapacity> {
  const memberToken = await getMemberToken();
  if (!memberToken) return { atCapacity: false, current: 0, limit: 0 };
  return getPlayaos(memberToken).applications.capacity();
}

/**
 * Admin applications list read (PLA-1322). Delegates to the `applications`
 * facade; the action keeps its signature so the page is unchanged.
 */
export async function getApplications(statusOrFilters?: string | ApplicationFilters) {
  const filters: ApplicationFilters =
    typeof statusOrFilters === "string" ? { status: statusOrFilters } : statusOrFilters || {};

  const memberToken = await getMemberToken();
  if (!memberToken) return [];

  return getPlayaos(memberToken).applications.listAdmin({
    status: filters.status,
    search: filters.search,
    virginBurner: filters.virginBurner,
    hasReferral: filters.hasReferral,
  });
}

export async function sendInterviewInvite(applicationId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "invite" }, member.id);
      invalidate.adminApplications();
    },
    { action: "sendInterviewInvite" },
  );
}

export async function approveApplication(applicationId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(
        applicationId,
        { action: "transition", to: "approved", activateMemberOnApproval: true },
        member.id,
      );
      invalidate.adminApplications();
    },
    { action: "approveApplication" },
  );
}

export async function rejectApplication(applicationId: string, reason: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "transition", to: "rejected", reason }, member.id);
      invalidate.adminApplications();
    },
    { action: "rejectApplication" },
  );
}

export async function waitlistApplication(applicationId: string, reason?: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "transition", to: "waitlisted", reason }, member.id);
      invalidate.adminApplications();
    },
    { action: "waitlistApplication" },
  );
}

export async function assignInterviewer(applicationId: string, interviewerId: string | null): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "assign_interviewer", interviewerId }, member.id);
      invalidate.adminApplications();
      track(member.id, EVENTS.INTERVIEWER_ASSIGNED, { applicationId, interviewerId });
    },
    { action: "assignInterviewer" },
  );
}

export async function markInterviewComplete(applicationId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "transition", to: "interviewed" }, member.id);
      invalidate.adminApplications();
      track(member.id, EVENTS.INTERVIEW_COMPLETED, { applicationId });
    },
    { action: "markInterviewComplete" },
  );
}

export async function addRedFlag(applicationId: string, flag: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "red_flag", flag }, member.id);
      invalidate.adminApplications();
      track(member.id, EVENTS.RED_FLAG_ADDED, { applicationId });
    },
    { action: "addRedFlag" },
  );
}

export async function scheduleManualInterview(applicationId: string, scheduledAt: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "schedule_manual", scheduledAt }, member.id);
      invalidate.adminApplications();
      try {
        track(member.id, EVENTS.INTERVIEW_SCHEDULED_MANUAL, { applicationId });
      } catch (err) {
        logError(err, { action: "scheduleManualInterview", extra: { source: "analytics" } });
      }
    },
    { action: "scheduleManualInterview" },
  );
}

export async function getAdminUsers() {
  const { applications } = await requirePlayaosAdmin();
  return applications.adminUsers();
}

export async function getInterviewerWorkload() {
  const { applications } = await requirePlayaosAdmin();
  return applications.interviewerWorkload();
}

export async function addInterviewNote(applicationId: string, note: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "interview_note", note }, member.id);
      invalidate.adminApplications();
      track(member.id, EVENTS.INTERVIEW_NOTE_ADDED, { applicationId });
    },
    { action: "addInterviewNote" },
  );
}

export interface ApplicationReferrerOption {
  id: string;
  displayName: string;
}

/** Search camp members for the applicant "referred by" autocomplete. */
export async function searchApplicationReferrers(
  query: string,
  excludeUserId?: string | null,
): Promise<ApplicationReferrerOption[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const { applications } = await requirePlayaosAdmin();
  return applications.searchReferrers(trimmed, excludeUserId);
}

/** Set or clear the applicant's referred-by member. Auto-saves from the detail UI. */
export async function updateApplicationReferrer(
  applicationId: string,
  referrerUserId: string | null,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const member = await domains.session.getCurrentMember();
      if (!member) throw new AuthError();
      await domains.applications.workflow(applicationId, { action: "referrer", referrerUserId }, member.id);
      invalidate.adminApplications();
      invalidate.adminProfiles();
    },
    { action: "updateApplicationReferrer" },
  );
}
