import {
  type ApplicationAdmin as ApiApplicationAdmin,
  ApiClientError,
  type ApplicationStatus,
  type ApplicationWorkflowInput,
  type PlayaOSClient,
} from "@playaos/api-client";

import { logError } from "@/lib/errors/logger";
import { restrictToEligibleReferrers } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Admin applications-list row. The admin table and the applications page already
 * consume the legacy snake_case shape (`profile`, `referred_by`, `why_join`, …),
 * so the facade's normalized shape matches it — the swap must not rewrite the
 * page tree (PLA-1189). Only the fields the table/kanban actually read are
 * supplied; `why_join`/`interviewer_notes` are carried for the declared props
 * but are not rendered.
 */
export interface AdminApplicationRow {
  workflowCapabilities?: ApiApplicationAdmin["workflowCapabilities"];
  id: string;
  status: string | null;
  why_join: string | null;
  burning_man_before: boolean | null;
  assigned_interviewer_id: string | null;
  interviewer_notes: unknown[];
  created_at: string | null;
  profile: { id: string; name: string | null; email: string; phone: string | null } | null;
  referred_by: { id: string; name: string | null } | null;
}

export interface ApplicationListFilters {
  /** A specific status, or `"all"` (unfiltered). */
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

export interface ApplicationCapacity {
  atCapacity: boolean;
  current: number;
  limit: number;
}

/**
 * Admin application detail row (PLA-1332). The detail page reads the legacy
 * snake_case shape (`profile`, `referred_by`, `why_join`, …), so the normalized
 * shape matches it and only the fetch changes.
 *
 * `birthday` exists on the legacy `applications` row and on the applicant
 * profile; playa-os keeps only the profile copy, so the playaos half surfaces it
 * on both `birthday` and `profile.birthday` (the page reads `?? profile.birthday`).
 */
export interface AdminApplicationDetail {
  id: string;
  user_id: string;
  status: string | null;
  year: number;
  why_join: string | null;
  how_heard: string | null;
  burning_man_before: boolean | null;
  burning_man_experience: string | null;
  shelter_type: string | null;
  shelter_mates: string | null;
  ticket_status: string | null;
  build_available: boolean | null;
  build_arrival: string | null;
  build_skills: string | null;
  strike_available: boolean | null;
  strike_departure: string | null;
  strike_help: string | null;
  interview_scheduled_at: string | null;
  interviewed_at: string | null;
  assigned_interviewer_id: string | null;
  decision: string | null;
  rejection_reason: string | null;
  created_at: string | null;
  socials: string | null;
  interviewer_notes: unknown;
  interview_red_flags: unknown;
  birthday: string | null;
  profile: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    birthday: string | null;
  } | null;
  referred_by: { id: string; name: string | null } | null;
}

export interface ApplicationActivityItem {
  id: string;
  type: "audit" | "message";
  timestamp: string;
  action?: string;
  details?: Record<string, unknown>;
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  from_email?: string;
  actor_name?: string;
}

type ApplicationMessageResult = { success: true } | { error: string };

export interface ApplicationReferrerOption {
  id: string;
  displayName: string;
}
export interface ApplicationInterviewerWorkload {
  interviewer_id: string | null;
  interviewer_name: string | null;
  pending_interviews: number | null;
  completed_interviews: number | null;
  total_assigned: number | null;
  last_assigned_at: string | null;
}

export interface ApplicationsDomain {
  adminUsers(): Promise<Array<{ id: string; name: string | null }>>;
  interviewerWorkload(): Promise<ApplicationInterviewerWorkload[]>;
  searchReferrers(query: string, excludeUserId?: string | null): Promise<ApplicationReferrerOption[]>;
  sendMessage(id: string, subject: string, body: string, actorId: string): Promise<ApplicationMessageResult>;
  activity(id: string): Promise<ApplicationActivityItem[]>;
  workflow(id: string, input: ApplicationWorkflowInput, actorId: string): Promise<void>;
  /** Admin applications list for the current cycle (PLA-1322). */
  listAdmin(filters?: ApplicationListFilters): Promise<AdminApplicationRow[]>;
  /** One application's full admin detail, or `null` when not found (PLA-1332). */
  getById(id: string): Promise<AdminApplicationDetail | null>;
  /** Approved count against the camp cap (PLA-1328). */
  capacity(): Promise<ApplicationCapacity>;
}

/**
 * The admin applications view is current-cycle. Both backends pin to the
 * calendar year for parity with the legacy read; the API defaults to the org's
 * active camp year, so the year is passed explicitly during the swap.
 */
function currentYear(): number {
  return new Date().getFullYear();
}

export function getCampCapacity(): number {
  const capacity = Number.parseInt(process.env.CAMP_CAPACITY || "0", 10);
  return Number.isFinite(capacity) && capacity > 0 ? capacity : 0;
}

function fromApiAdmin(row: ApiApplicationAdmin): AdminApplicationRow {
  const name = [row.firstName, row.lastName].filter(Boolean).join(" ") || null;
  return {
    id: row.id,
    status: row.status ?? null,
    why_join: row.whyJoin ?? null,
    burning_man_before: row.burningManBefore ?? null,
    assigned_interviewer_id: row.assignedInterviewerId ?? null,
    interviewer_notes: [],
    created_at: row.createdAt,
    profile: { id: row.userId, name, email: row.email ?? "", phone: row.phone ?? null },
    referred_by: row.referrer ? { id: row.referrer.id, name: row.referrer.name } : null,
    ...(row.workflowCapabilities ? { workflowCapabilities: row.workflowCapabilities } : {}),
  };
}

function fromApiDetail(row: ApiApplicationAdmin): AdminApplicationDetail {
  const name = [row.firstName, row.lastName].filter(Boolean).join(" ") || null;
  return {
    id: row.id,
    user_id: row.userId,
    status: row.status ?? null,
    year: row.year,
    why_join: row.whyJoin ?? null,
    how_heard: row.howHeard ?? null,
    burning_man_before: row.burningManBefore ?? null,
    burning_man_experience: row.burningManExperience ?? null,
    shelter_type: row.shelterType ?? null,
    shelter_mates: row.shelterMates ?? null,
    ticket_status: row.ticketStatus ?? null,
    build_available: row.buildAvailable ?? null,
    build_arrival: row.buildArrival ?? null,
    build_skills: row.buildSkills ?? null,
    strike_available: row.strikeAvailable ?? null,
    strike_departure: row.strikeDeparture ?? null,
    strike_help: row.strikeHelp ?? null,
    interview_scheduled_at: row.interviewScheduledAt ?? null,
    interviewed_at: row.interviewedAt ?? null,
    assigned_interviewer_id: row.assignedInterviewerId ?? null,
    decision: row.decision ?? null,
    rejection_reason: row.rejectionReason ?? null,
    created_at: row.createdAt,
    socials: row.socials ?? null,
    interviewer_notes: row.interviewerNotes,
    interview_red_flags: row.interviewRedFlags,
    // playa-os keeps the birthday on the applicant profile; surface it on both
    // keys so the page's `application.birthday ?? profile.birthday` is stable.
    birthday: row.birthday ?? null,
    profile: {
      id: row.userId,
      name,
      email: row.email ?? null,
      phone: row.phone ?? null,
      birthday: row.birthday ?? null,
    },
    referred_by: row.referrer ? { id: row.referrer.id, name: row.referrer.name } : null,
  };
}

/** The API pages at 100. The page renders the whole cycle, so follow the cursor. */
const PAGE_LIMIT = 100;
/** Bound the follow so a broken cursor cannot hang the page. */
const MAX_PAGES = 50;

/** PlayaOS over REST: `GET /admin/applications` + `/admin/applications/capacity`. */
function playaosApplications(getClient: () => PlayaOSClient): ApplicationsDomain {
  return {
    async adminUsers() {
      return (await getClient().admin.applications.workflowOptions()).admins;
    },
    async interviewerWorkload() {
      const { workload } = await getClient().admin.applications.workflowOptions();
      return workload.map((row) => ({
        interviewer_id: row.interviewerId,
        interviewer_name: row.interviewerName,
        pending_interviews: row.pendingInterviews,
        completed_interviews: row.completedInterviews,
        total_assigned: row.totalAssigned,
        last_assigned_at: row.lastAssignedAt,
      }));
    },
    async searchReferrers(query, excludeUserId) {
      return (
        await getClient().admin.applications.workflowOptions({ q: query, excludeUserId: excludeUserId ?? undefined })
      ).referrers;
    },
    async sendMessage(id, subject, body) {
      try {
        await getClient().admin.applications.sendMessage(id, { subject, body });
        return { success: true };
      } catch (error) {
        if (error instanceof ApiClientError) return { error: error.message };
        throw error;
      }
    },
    async activity(id) {
      const result = await getClient().admin.applications.activity(id);
      return result.data.map(({ fromEmail, actorName, ...item }) => ({
        ...item,
        from_email: fromEmail,
        actor_name: actorName,
      }));
    },
    async workflow(id, input) {
      await getClient().admin.applications.workflow(id, input);
    },
    async listAdmin(filters = {}) {
      const status = filters.status && filters.status !== "all" ? (filters.status as ApplicationStatus) : undefined;
      const rows: AdminApplicationRow[] = [];
      let cursor: string | undefined;

      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await getClient().admin.applications.list({
          status,
          year: currentYear(),
          q: filters.search || undefined,
          virginBurner: filters.virginBurner === undefined ? undefined : filters.virginBurner ? "true" : "false",
          hasReferral: filters.hasReferral === undefined ? undefined : filters.hasReferral ? "true" : "false",
          limit: PAGE_LIMIT,
          cursor,
        });
        rows.push(...result.data.map(fromApiAdmin));
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }

      return rows;
    },
    async getById(id) {
      try {
        return fromApiDetail(await getClient().admin.applications.getDetail(id));
      } catch (error) {
        // A missing application is "no row", not a facade failure.
        if (error instanceof ApiClientError && (error.status === 404 || error.status === 401)) return null;
        throw error;
      }
    },
    async capacity() {
      return getClient().admin.applications.capacity({ year: currentYear() });
    },
  };
}

/** Legacy: the existing Supabase reads, moved behind the operations. */
function legacyApplications(): ApplicationsDomain {
  return {
    async adminUsers() {
      const { data } = await createServiceClient()
        .from("profiles")
        .select("id, name")
        .eq("role", "admin")
        .order("name");
      return data ?? [];
    },
    async interviewerWorkload() {
      const { data } = await createServiceClient()
        .from("interviewer_workload")
        .select("*")
        .order("pending_interviews", { ascending: true });
      return data ?? [];
    },
    async searchReferrers(query, excludeUserId) {
      let q = restrictToEligibleReferrers(createServiceClient().from("profiles").select("id, name"))
        .ilike("name", `%${query}%`)
        .order("name")
        .limit(8);
      if (excludeUserId) q = q.neq("id", excludeUserId);
      const { data, error } = await q;
      if (error) {
        logError(error, { action: "searchApplicationReferrers" });
        return [];
      }
      return (data ?? []).map((p) => ({ id: p.id, displayName: p.name || "Unknown" }));
    },
    async sendMessage(id, subject, body, actorId) {
      const legacy = await import("./applications-legacy-messages");
      const result = await legacy.sendApplicationMessage(id, subject, body, actorId);
      return result.error !== undefined ? { error: result.error } : { success: true };
    },
    async activity(id) {
      const legacy = await import("./applications-legacy-messages");
      return legacy.getApplicationActivity(id);
    },
    async workflow(id, input, actorId) {
      const legacy = await import("./applications-legacy-workflow");
      switch (input.action) {
        case "invite":
          return legacy.sendInterviewInvite(id, actorId);
        case "assign_interviewer":
          return legacy.assignInterviewer(id, input.interviewerId, actorId);
        case "schedule_manual":
          return legacy.scheduleManualInterview(id, input.scheduledAt, actorId);
        case "red_flag":
          return legacy.addRedFlag(id, input.flag, actorId);
        case "interview_note":
          return legacy.addInterviewNote(id, input.note, actorId);
        case "referrer":
          return legacy.updateApplicationReferrer(id, input.referrerUserId, actorId);
        case "transition":
          switch (input.to) {
            case "approved":
              return legacy.approveApplication(id, actorId);
            case "rejected":
              return legacy.rejectApplication(id, input.reason ?? "", actorId);
            case "waitlisted":
              return legacy.waitlistApplication(id, input.reason, actorId);
            case "interviewed":
              return legacy.markInterviewComplete(id, actorId);
          }
      }
    },
    async listAdmin(filters = {}) {
      const supabase = createServiceClient();

      let query = supabase
        .from("applications")
        .select(
          `
          *,
          profile:profiles!applications_user_id_fkey(id, name, email, phone),
          referred_by:profiles!applications_referred_by_user_id_fkey(id, name)
        `,
        )
        .eq("year", currentYear())
        .order("created_at", { ascending: false });

      if (filters.status && filters.status !== "all") {
        query = query.eq("status", filters.status);
      }
      if (filters.virginBurner !== undefined) {
        query = query.eq("burning_man_before", !filters.virginBurner);
      }
      if (filters.hasReferral !== undefined) {
        query = filters.hasReferral
          ? query.not("referred_by_user_id", "is", null)
          : query.is("referred_by_user_id", null);
      }

      const { data, error } = await query;
      if (error) {
        logError(error, { action: "applications.listAdmin" });
        throw new Error("Applications could not be loaded.");
      }

      const rows = ((data ?? []) as unknown as AdminApplicationRow[]).map((row) => ({
        ...row,
        // This policy belongs only to the frozen legacy backend. Modern API rows
        // must retain absent capabilities as read-only until their server is upgraded.
        workflowCapabilities: {
          transitions: ["approved", "rejected"].map((to) => ({
            to: to as "approved" | "rejected",
            enabled: ["invite_sent", "interview_scheduled", "interviewed"].includes(row.status ?? ""),
          })),
          invite: {
            enabled: ["pending", "invite_sent"].includes(row.status ?? "") && !!row.assigned_interviewer_id,
            reason: !row.assigned_interviewer_id ? "Assign an interviewer first" : undefined,
          },
          interviewNote: { enabled: true },
          annotations: { notes: false, tags: false, scores: false },
        },
      }));

      // Client-side search on the joined profile (name/email), as before.
      if (filters.search) {
        const needle = filters.search.toLowerCase();
        return rows.filter((app) => {
          const name = app.profile?.name?.toLowerCase();
          const email = app.profile?.email?.toLowerCase();
          return name?.includes(needle) || email?.includes(needle);
        });
      }

      return rows;
    },

    async getById(id) {
      const supabase = createServiceClient();
      const { data, error } = await supabase
        .from("applications")
        .select(
          `
          *,
          profile:profiles!applications_user_id_fkey(id, name, email, phone, birthday),
          referred_by:profiles!applications_referred_by_user_id_fkey(id, name)
        `,
        )
        .eq("id", id)
        .single();
      if (error || !data) return null;
      return data as unknown as AdminApplicationDetail;
    },

    async capacity() {
      const limit = getCampCapacity();
      if (limit <= 0) return { atCapacity: false, current: 0, limit: 0 };

      const supabase = createServiceClient();
      const { count, error } = await supabase
        .from("applications")
        .select("*", { count: "exact", head: true })
        .eq("year", currentYear())
        .eq("status", "approved");
      if (error) throw new Error(`Failed to get approved count: ${error.message}`);

      const current = count || 0;
      return { atCapacity: current >= limit, current, limit };
    },
  };
}

export function buildApplicationsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("applications"),
): ApplicationsDomain {
  return backend === "playaos" ? playaosApplications(getClient) : legacyApplications();
}
