import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";
import type { Database, Json } from "@/types/database";

type Client = SupabaseClient<Database>;

export interface AdminActivityItem {
  id: string;
  createdAt: string;
  summary: string;
  detail?: string;
  href: string;
}

export interface CelebrationItem {
  id: string;
  kind: "approval" | "payment" | "milestone";
  occurredAt: string;
  title: string;
  subtitle?: string;
  href: string;
}

/**
 * `status_changed` rows whose `new_status` is in this set always have an explicit
 * partner audit row written by the server action (e.g. `approved`, `waitlisted`,
 * `interview_invite_sent`). We hide the trigger-generated row to avoid duplicates.
 *
 * `pending` is NOT suppressed — applicant submission has no explicit partner, so
 * the `status_changed` row is the only source of "Application submitted".
 *
 * Anything not in the set still surfaces (safety valve for future statuses).
 */
const SUPPRESSED_NEW_STATUSES = new Set([
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
]);

function asDetailsRecord(details: Json): Record<string, unknown> {
  if (details && typeof details === "object" && !Array.isArray(details)) {
    return details as Record<string, unknown>;
  }
  return {};
}

export function shouldKeepActivityRow(row: { action: string; details: Json }): boolean {
  if (row.action !== "status_changed") {
    return true;
  }
  const details = asDetailsRecord(row.details);
  const newStatus = details.new_status != null ? String(details.new_status) : "";
  return !SUPPRESSED_NEW_STATUSES.has(newStatus);
}

export function buildActivitySubtitle(
  applicantName: string,
  actorName: string | null,
  isApplicantAction: boolean,
): string {
  if (!actorName || isApplicantAction) {
    return applicantName;
  }
  return `${applicantName} · ${actorName}`;
}

/**
 * Maps an audit-log row to the human-readable {summary, detail} pair shown on
 * the admin dashboard activity feed. See
 * docs/superpowers/specs/2026-06-14-admin-activity-feed-cleanup-design.md.
 */
export function formatActivitySummary(
  action: string,
  details: Json,
  applicantName: string,
  actorName: string | null,
  interviewerName: string | null,
): { summary: string; detail?: string } {
  const d = asDetailsRecord(details);

  switch (action) {
    case "application_started":
      return {
        summary: "Started an application",
        detail: buildActivitySubtitle(applicantName, actorName, true),
      };

    case "status_changed": {
      const newStatus = d.new_status != null ? String(d.new_status) : "?";
      if (newStatus === "pending") {
        return {
          summary: "Application submitted",
          detail: buildActivitySubtitle(applicantName, actorName, true),
        };
      }
      // Fallback for unexpected transitions — keep the old raw-arrow format.
      const oldStatus = d.old_status != null ? String(d.old_status) : "?";
      return {
        summary: `${applicantName}: ${oldStatus} → ${newStatus}`,
        detail: actorName ?? undefined,
      };
    }

    case "interview_invite_sent":
      return {
        summary: "Awaiting interview scheduling",
        detail: buildActivitySubtitle(applicantName, actorName, true),
      };

    case "interview_scheduled":
      return { summary: "Interview scheduled", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "interview_completed":
      return { summary: "Interview completed", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "interviewer_assigned":
      return {
        summary: interviewerName ? `Interviewer assigned: ${interviewerName}` : "Interviewer assigned",
        detail: buildActivitySubtitle(applicantName, actorName, false),
      };

    case "interviewer_changed":
      return {
        summary: interviewerName ? `Interviewer changed to ${interviewerName}` : "Interviewer changed",
        detail: buildActivitySubtitle(applicantName, actorName, false),
      };

    case "interviewer_unassigned":
      return { summary: "Interviewer removed", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "approved":
      return { summary: "Approved", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "waitlisted": {
      const reason = typeof d.reason === "string" && d.reason ? d.reason : null;
      const base = applicantName;
      const detail = reason ? `${base} · ${reason}` : base;
      return { summary: "Waitlisted", detail };
    }

    case "rejected":
      return { summary: "Not admitted", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "note_added":
      return { summary: "Note added", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "message_sent":
      return { summary: "Outbound message", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "message_received":
      return {
        summary: "Inbound message",
        detail: buildActivitySubtitle(applicantName, actorName, true),
      };

    case "red_flag_added":
      return { summary: "Flag raised", detail: buildActivitySubtitle(applicantName, actorName, false) };

    default:
      return {
        summary: `${applicantName} — ${action.replace(/_/g, " ")}`,
        detail: actorName ?? undefined,
      };
  }
}

export async function fetchAdminActivityFeed(supabase: Client, year: number, limit = 15): Promise<AdminActivityItem[]> {
  // Over-fetch so we have headroom after suppression filtering.
  const fetchLimit = Math.min(limit * 3, 60);

  const { data: rows, error } = await supabase
    .from("application_audit_logs")
    .select(
      `
      id,
      action,
      actor_user_id,
      created_at,
      details,
      application:applications!inner(
        id,
        year,
        profile:profiles!applications_user_id_fkey(name)
      )
    `,
    )
    .eq("application.year", year)
    .order("created_at", { ascending: false })
    .limit(fetchLimit);

  if (error) {
    logError(error, { action: "fetchAdminActivityFeed", extra: { year } });
    return [];
  }
  if (!rows?.length) {
    return [];
  }

  const kept = rows
    .filter((row): row is typeof row & { created_at: string } => Boolean(row.created_at))
    .filter((row) => shouldKeepActivityRow({ action: row.action, details: row.details }))
    .slice(0, limit);

  // Batch-resolve actor names.
  const actorIds = [...new Set(kept.map((r) => r.actor_user_id).filter(Boolean))] as string[];
  const actorMap = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: actors, error: actorsError } = await supabase.from("profiles").select("id, name").in("id", actorIds);
    if (actorsError) {
      logError(actorsError, { action: "fetchAdminActivityFeed.actors", extra: { year } });
    }
    for (const a of actors ?? []) {
      if (a.id && a.name) {
        actorMap.set(a.id, a.name);
      }
    }
  }

  // Batch-resolve interviewer names for interviewer_assigned/changed rows.
  // assignInterviewer writes `details.interviewer_id` as the admin profile id —
  // the same value stored in applications.assigned_interviewer_id — so resolve
  // straight against profiles, not the interviewers table.
  const interviewerIds: string[] = [];
  for (const row of kept) {
    if (row.action !== "interviewer_assigned" && row.action !== "interviewer_changed") {
      continue;
    }
    const d = asDetailsRecord(row.details);
    const id = typeof d.interviewer_id === "string" ? d.interviewer_id : null;
    if (id) {
      interviewerIds.push(id);
    }
  }
  const interviewerNameMap = new Map<string, string>();
  if (interviewerIds.length > 0) {
    const uniqueInterviewerIds = [...new Set(interviewerIds)];
    const { data: interviewerProfiles, error: interviewerProfilesError } = await supabase
      .from("profiles")
      .select("id, name")
      .in("id", uniqueInterviewerIds);
    if (interviewerProfilesError) {
      logError(interviewerProfilesError, {
        action: "fetchAdminActivityFeed.interviewerProfiles",
        extra: { year },
      });
    }
    for (const p of interviewerProfiles ?? []) {
      if (p.id && p.name) {
        interviewerNameMap.set(p.id, p.name);
      }
    }
  }

  return kept.map((row) => {
    const app = row.application as {
      id: string;
      profile: { name: string | null } | null;
    };
    const applicantName = app.profile?.name?.trim() || "Applicant";
    const actorName = row.actor_user_id ? (actorMap.get(row.actor_user_id) ?? null) : null;
    const d = asDetailsRecord(row.details);
    const interviewerId = typeof d.interviewer_id === "string" ? d.interviewer_id : null;
    const interviewerName = interviewerId ? (interviewerNameMap.get(interviewerId) ?? null) : null;
    const { summary, detail } = formatActivitySummary(
      row.action,
      row.details,
      applicantName,
      actorName,
      interviewerName,
    );
    return {
      id: row.id,
      createdAt: row.created_at,
      summary,
      detail,
      href: `/admin/applications/${app.id}`,
    };
  });
}

export async function fetchAdminCelebrations(supabase: Client, year: number, limit = 6): Promise<CelebrationItem[]> {
  const [approvalsRes, paymentsRes, approvedCountRes, attendeeCountRes, unpaidAttendeeCountRes, higherTierCountRes] =
    await Promise.all([
      supabase
        .from("applications")
        .select("id, decision_made_at, profile:profiles!applications_user_id_fkey(name)")
        .eq("status", "approved")
        .eq("year", year)
        .not("decision_made_at", "is", null)
        .order("decision_made_at", { ascending: false })
        .limit(limit),
      supabase
        .from("payments")
        .select(
          "id, amount, created_at, payment_status, user_id, profile:profiles!payments_user_id_fkey(name), dues_payments!payment_line_items_payment_id_fkey!inner(year)",
        )
        .eq("payment_status", "succeeded")
        .eq("dues_payments.year", year)
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("applications")
        .select("*", { count: "exact", head: true })
        .eq("status", "approved")
        .eq("year", year),
      supabase
        .from("member_dues_status")
        .select("*", { count: "exact", head: true })
        .eq("year", year)
        .eq("attendance_response", "attending"),
      supabase
        .from("member_dues_status")
        .select("*", { count: "exact", head: true })
        .eq("year", year)
        .eq("attendance_response", "attending")
        .not("has_paid_base_dues", "is", true),
      supabase
        .from("member_camp_years")
        .select("user_id, profile:profiles!member_camp_years_user_id_fkey!inner(selected_dues_tier)", {
          count: "exact",
          head: true,
        })
        .eq("year", year)
        .in("profile.selected_dues_tier", ["standard", "supporter", "patron"]),
    ]);

  if (approvalsRes.error) {
    logError(approvalsRes.error, { action: "fetchAdminCelebrations.approvals", extra: { year, limit } });
  }
  if (paymentsRes.error) {
    logError(paymentsRes.error, { action: "fetchAdminCelebrations.payments", extra: { year, limit } });
  }
  if (approvedCountRes.error) {
    logError(approvedCountRes.error, { action: "fetchAdminCelebrations.approvedCount", extra: { year } });
  }
  if (attendeeCountRes.error) {
    logError(attendeeCountRes.error, { action: "fetchAdminCelebrations.attendeeCount", extra: { year } });
  }
  if (unpaidAttendeeCountRes.error) {
    logError(unpaidAttendeeCountRes.error, { action: "fetchAdminCelebrations.unpaidAttendeeCount", extra: { year } });
  }
  if (higherTierCountRes.error) {
    logError(higherTierCountRes.error, { action: "fetchAdminCelebrations.higherTierCount", extra: { year } });
  }

  const items: CelebrationItem[] = [];

  for (const row of approvalsRes.data ?? []) {
    const profile = row.profile as { name: string | null } | null;
    const at = row.decision_made_at;
    if (!at) {
      continue;
    }
    const name = profile?.name?.trim() || "A member";
    items.push({
      id: `approval-${row.id}`,
      kind: "approval",
      occurredAt: at,
      title: `${name} is coming to camp`,
      subtitle: "Application approved",
      href: `/admin/applications/${row.id}`,
    });
  }

  for (const row of paymentsRes.data ?? []) {
    const profile = row.profile as { name: string | null } | null;
    const at = row.created_at;
    if (!at) {
      continue;
    }
    const name = profile?.name?.trim() || "A member";
    items.push({
      id: `payment-${row.id}`,
      kind: "payment",
      occurredAt: at,
      title: `${name} completed a payment`,
      subtitle: `$${Number(row.amount).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`,
      href: "/admin/payments",
    });
  }

  const latestEventAt =
    items.reduce<string | null>((latest, item) => {
      if (!latest) {
        return item.occurredAt;
      }

      return new Date(item.occurredAt).getTime() > new Date(latest).getTime() ? item.occurredAt : latest;
    }, null) ?? new Date().toISOString();
  const approvedCount = approvedCountRes.count ?? 0;
  if (approvedCount >= 100) {
    items.push({
      id: `milestone-approved-${year}`,
      kind: "milestone",
      occurredAt: latestEventAt,
      title: `Goal reached: ${approvedCount} approved campers`,
      subtitle: "Target was 100+ campers",
      href: "/admin/applications",
    });
  }

  const attendeeCount = attendeeCountRes.count ?? 0;
  const unpaidAttendeeCount = unpaidAttendeeCountRes.count ?? 0;
  if (attendeeCount > 0 && unpaidAttendeeCount === 0) {
    items.push({
      id: `milestone-dues-${year}`,
      kind: "milestone",
      occurredAt: latestEventAt,
      title: "Goal reached: 100% dues payment",
      subtitle: `All ${attendeeCount} attending members are paid`,
      href: "/admin/dues",
    });
  }

  const higherTierCount = higherTierCountRes.count ?? 0;
  if (higherTierCount > 0) {
    items.push({
      id: `milestone-higher-tier-${year}`,
      kind: "milestone",
      occurredAt: latestEventAt,
      title: "Goal progress: higher-tier support",
      subtitle: `${higherTierCount} members selected a tier above Base`,
      href: "/admin/dues",
    });
  }

  items.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  return items.slice(0, limit);
}
