import Link from "next/link";

import { AlertTriangle, Calendar, DollarSign, FileText, Mail, Users } from "lucide-react";

import { AdminActivityFeed } from "@/components/dashboard/admin-activity-feed";
import { AdminCelebrations } from "@/components/dashboard/admin-celebrations";
import { AdminGoals } from "@/components/dashboard/admin-goals";
import { AdminStats } from "@/components/dashboard/admin-stats";
import { PageHeader } from "@/components/page-header";
import { isBaseDuesType } from "@/lib/payments/utils";
import { globalBackend } from "@/lib/playaos/flag";
import { fetchAdminActivityFeed, fetchAdminCelebrations } from "@/lib/queries/admin-dashboard-feed";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const statusBadgeClass: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-800",
  approved: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
};

export default async function AdminDashboardPage() {
  if (globalBackend() === "playaos") {
    const { PlayaosDashboard } = await import("./playaos-dashboard");
    return <PlayaosDashboard />;
  }
  const supabase = await createClient();
  const adminSupabase = createServiceClient();
  const year = new Date().getFullYear();
  const today = new Date().toISOString().split("T")[0];

  // All lightweight count queries in parallel
  const [
    { count: memberCount },
    { count: adminCount },
    { count: pendingApplications },
    { data: duesSummary },
    { count: unpaidCount },
    { data: docs },
    { count: upcomingShifts },
    { data: recentApps },
    { count: liabilityCount },
    { count: shiftGapCount },
    { count: unpaidAttendingCount },
    { count: confirmedAttendingCount },
    { count: neverLoggedInCount },
    { data: recentSignups },
    activityFeed,
    celebrations,
  ] = await Promise.all([
    supabase.from("profiles").select("*", { count: "exact", head: true }).eq("status", "active").eq("role", "member"),
    supabase.from("profiles").select("*", { count: "exact", head: true }).eq("status", "active").eq("role", "admin"),
    supabase.from("applications").select("*", { count: "exact", head: true }).eq("status", "pending").eq("year", year),
    supabase.from("dues_summary").select("dues_type, total_collected").eq("year", year),
    supabase.from("member_dues_status").select("*", { count: "exact", head: true }).eq("has_paid_base_dues", false),
    supabase
      .from("documents")
      .select("id, document_signatures(count)")
      .eq("document_type", "required")
      .eq("is_active", true)
      .eq("year", year),
    supabase.from("shifts").select("*", { count: "exact", head: true }).gte("shift_date", today).eq("year", year),
    supabase
      .from("applications")
      .select("id, status, submitted_at, profile:profiles!applications_user_id_fkey(name, email)")
      .eq("year", year)
      .order("submitted_at", { ascending: false })
      .limit(5),
    // Liability alerts: members arriving soon with unsigned required documents
    supabase.from("liability_alerts").select("*", { count: "exact", head: true }),
    // Shift gap: active members with travel dates but no assigned shifts
    supabase.from("shift_gap_members").select("*", { count: "exact", head: true }),
    // Attendance-segmented unpaid count
    supabase
      .from("member_dues_status")
      .select("*", { count: "exact", head: true })
      .eq("has_paid_base_dues", false)
      .eq("attendance_response", "attending"),
    // Confirmed attending count
    supabase
      .from("member_dues_status")
      .select("*", { count: "exact", head: true })
      .eq("attendance_response", "attending"),
    // Never logged in count
    supabase.from("member_dues_status").select("*", { count: "exact", head: true }).eq("has_logged_in", false),
    adminSupabase
      .from("profiles")
      .select("id, name")
      .eq("role", "member")
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(3),
    fetchAdminActivityFeed(adminSupabase, year),
    fetchAdminCelebrations(adminSupabase, year),
  ]);

  const totalHeadcount = (memberCount || 0) + (adminCount || 0);
  const duesSummaryRows = duesSummary ?? [];
  const totalCollected = duesSummaryRows.reduce((sum, s) => sum + (s.total_collected || 0), 0);
  const targetBudget = duesSummaryRows
    .filter((s) => isBaseDuesType(s.dues_type))
    .reduce((sum, s) => sum + (s.total_collected || 0), 0);
  const campTent = duesSummaryRows.find((s) => s.dues_type === "donation")?.total_collected ?? 0;

  // Document completion
  const totalSignatures =
    docs?.reduce((sum, d) => {
      const sigCount = (d.document_signatures as { count: number }[] | null)?.[0]?.count || 0;
      return sum + sigCount;
    }, 0) || 0;
  const expectedSignatures = (docs?.length || 0) * totalHeadcount;
  const documentCompletion =
    !docs || docs.length === 0
      ? 100
      : expectedSignatures > 0
        ? Math.round((totalSignatures / expectedSignatures) * 100)
        : 0;

  const stats = {
    year,
    totalHeadcount,
    memberCount: memberCount || 0,
    adminCount: adminCount || 0,
    pendingApplications: pendingApplications || 0,
    totalCollected,
    unpaidMembers: unpaidCount || 0,
    unpaidAttending: unpaidAttendingCount || 0,
    confirmedAttending: confirmedAttendingCount || 0,
    documentCompletion,
    upcomingShifts: upcomingShifts || 0,
  };

  // Alert counts for summary cards
  const arrivingSoonCount = liabilityCount || 0;
  const noShiftsCount = shiftGapCount || 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Admin Dashboard" />

      <AdminStats stats={stats} />

      {/* Alert Summary Cards — link to detail pages */}
      {((unpaidAttendingCount || 0) > 0 ||
        arrivingSoonCount > 0 ||
        noShiftsCount > 0 ||
        (neverLoggedInCount || 0) > 0) && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(unpaidAttendingCount || 0) > 0 && (
            <Link href="/admin/dues" className="card bg-base-100 shadow transition-shadow hover:shadow-md">
              <div className="card-body flex-row items-center gap-3 p-4">
                <div className="rounded-lg bg-warning/10 p-2">
                  <DollarSign className="h-5 w-5 text-warning" />
                </div>
                <div>
                  <p className="font-semibold">{unpaidAttendingCount} attending, unpaid</p>
                  <p className="text-base-content/60 text-sm">View dues →</p>
                </div>
              </div>
            </Link>
          )}

          {arrivingSoonCount > 0 && (
            <Link href="/admin/reports/readiness" className="card bg-base-100 shadow transition-shadow hover:shadow-md">
              <div className="card-body flex-row items-center gap-3 p-4">
                <div className="rounded-lg bg-error/10 p-2">
                  <AlertTriangle className="h-5 w-5 text-error" />
                </div>
                <div>
                  <p className="font-semibold">{arrivingSoonCount} arriving in 2 days</p>
                  <p className="text-base-content/60 text-sm">Check readiness →</p>
                </div>
              </div>
            </Link>
          )}

          {noShiftsCount > 0 && (
            <Link href="/admin/shifts" className="card bg-base-100 shadow transition-shadow hover:shadow-md">
              <div className="card-body flex-row items-center gap-3 p-4">
                <div className="rounded-lg bg-info/10 p-2">
                  <Calendar className="h-5 w-5 text-info" />
                </div>
                <div>
                  <p className="font-semibold">
                    {noShiftsCount} member{noShiftsCount !== 1 ? "s" : ""} with travel dates
                  </p>
                  <p className="text-base-content/60 text-sm">Manage shifts →</p>
                </div>
              </div>
            </Link>
          )}

          {(neverLoggedInCount || 0) > 0 && (
            <Link
              href="/admin/reports/engagement"
              className="card bg-base-100 shadow transition-shadow hover:shadow-md"
            >
              <div className="card-body flex-row items-center gap-3 p-4">
                <div className="rounded-lg bg-warning/10 p-2">
                  <Users className="h-5 w-5 text-warning" />
                </div>
                <div>
                  <p className="font-semibold">{neverLoggedInCount} never logged in</p>
                  <p className="text-base-content/60 text-sm">View engagement funnel &rarr;</p>
                </div>
              </div>
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <AdminActivityFeed items={activityFeed} />
        <div className="flex flex-col gap-4">
          <AdminCelebrations items={celebrations} />
          <AdminGoals targetBudget={targetBudget} campTent={campTent} />
        </div>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-base-content text-lg">Recognition</h2>
          <p className="text-base-content/60 text-sm">Newest active members.</p>
        </div>
        <div className="card-body space-y-4">
          {recentSignups && recentSignups.length > 0 ? (
            <div>
              <p className="font-medium text-sm">Newest members</p>
              <ul className="mt-1 list-disc pl-5 text-base-content/80 text-sm">
                {recentSignups.map((profile) => (
                  <li key={profile.id}>{profile.name || "Member"}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Recent Applications */}
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <h2 className="font-semibold text-base-content text-lg">Recent Applications</h2>
          </div>
          <div className="card-body">
            {recentApps?.length ? (
              <div className="space-y-3">
                {recentApps.map((app) => {
                  const profile = app.profile as { name: string; email: string } | null;
                  return (
                    <div key={app.id} className="flex items-center justify-between">
                      <div>
                        <Link
                          href={`/admin/applications/${app.id}`}
                          className="font-medium text-base-content hover:text-primary hover:underline"
                        >
                          {profile?.name}
                        </Link>
                        <p className="text-base-content/60 text-sm">{profile?.email}</p>
                      </div>
                      <span
                        className={`badge ${statusBadgeClass[app.status ?? "pending"] || "bg-gray-100 text-gray-800"}`}
                      >
                        {app.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-base-content/60">No recent applications.</p>
            )}
            <Link href="/admin/applications" className="mt-4 block text-primary text-sm hover:underline">
              View all applications →
            </Link>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <h2 className="font-semibold text-base-content text-lg">Quick Actions</h2>
          </div>
          <div className="card-body space-y-2">
            <Link href="/admin/email" className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300">
              <div className="flex items-center gap-3">
                <Mail className="h-4 w-4 text-base-content/60" />
                <div>
                  <p className="font-medium text-base-content">Send Broadcast</p>
                  <p className="text-base-content/60 text-sm">Email all members</p>
                </div>
              </div>
            </Link>
            <Link href="/admin/shifts" className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300">
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-base-content/60" />
                <div>
                  <p className="font-medium text-base-content">Manage Shifts</p>
                  <p className="text-base-content/60 text-sm">View and create shifts</p>
                </div>
              </div>
            </Link>
            <Link
              href="/admin/payments"
              className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300"
            >
              <div className="flex items-center gap-3">
                <DollarSign className="h-4 w-4 text-base-content/60" />
                <div>
                  <p className="font-medium text-base-content">Payment Overview</p>
                  <p className="text-base-content/60 text-sm">Track collections</p>
                </div>
              </div>
            </Link>
            <Link
              href="/admin/documents"
              className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300"
            >
              <div className="flex items-center gap-3">
                <FileText className="h-4 w-4 text-base-content/60" />
                <div>
                  <p className="font-medium text-base-content">Documents</p>
                  <p className="text-base-content/60 text-sm">{documentCompletion}% signed</p>
                </div>
              </div>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
