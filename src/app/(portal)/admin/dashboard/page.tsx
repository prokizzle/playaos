import Link from "next/link";

import { LiabilityAlerts } from "@/components/admin/liability-alerts";
import { ShiftGapMembers } from "@/components/admin/shift-gap-members";
import { UnpaidMembers } from "@/components/admin/unpaid-members";
import { AdminStats } from "@/components/dashboard/admin-stats";
import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { createClient } from "@/lib/supabase/server";

import { sendBulkPaymentNudge, sendPaymentNudge } from "../dues/actions";

export default async function AdminDashboardPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get headcount breakdown (active members and admins attending this year)
  const { count: memberCount } = await supabase
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("status", "active")
    .eq("role", "member");

  const { count: adminCount } = await supabase
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("status", "active")
    .in("role", ["admin", "super_admin"]);

  const totalHeadcount = (memberCount || 0) + (adminCount || 0);

  const { count: pendingApplications } = await supabase
    .from("applications")
    .select("*", { count: "exact", head: true })
    .eq("status", "pending")
    .eq("year", year);

  // Get dues stats from summary view
  const { data: duesSummary } = await supabase.from("dues_summary").select("total_collected").eq("year", year);

  const totalCollected = duesSummary?.reduce((sum, s) => sum + (s.total_collected || 0), 0) || 0;

  // Get members who haven't paid base dues (full data for nudge component)
  const { data: unpaidMembers } = await supabase
    .from("member_dues_status")
    .select("user_id, name, email, member_status, total_paid")
    .eq("has_paid_base_dues", false);

  const unpaidCount = unpaidMembers?.length || 0;

  // Get document completion
  const { data: docs } = await supabase
    .from("documents")
    .select("id, document_signatures(count)")
    .eq("document_type", "required")
    .eq("is_active", true)
    .eq("year", year);

  const totalSignatures =
    docs?.reduce((sum, d) => {
      const sigCount = (d.document_signatures as { count: number }[] | null)?.[0]?.count || 0;
      return sum + sigCount;
    }, 0) || 0;
  const expectedSignatures = (docs?.length || 0) * totalHeadcount;
  const documentCompletion = expectedSignatures > 0 ? Math.round((totalSignatures / expectedSignatures) * 100) : 0;

  // Get upcoming shifts count
  const { count: upcomingShifts } = await supabase
    .from("shifts")
    .select("*", { count: "exact", head: true })
    .gte("shift_date", new Date().toISOString().split("T")[0])
    .eq("year", year);

  // Get recent applications
  const { data: recentApps } = await supabase
    .from("applications")
    .select(
      `
      id,
      status,
      submitted_at,
      profile:profiles!applications_user_id_fkey(name, email)
    `,
    )
    .eq("year", year)
    .order("submitted_at", { ascending: false })
    .limit(5);

  // Get liability alerts (members arriving soon without signed waivers)
  // This query manually computes what the liability_alerts view provides
  const today = new Date().toISOString().split("T")[0];
  const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

  // Get arriving members from member_camp_years joined with profiles
  const { data: arrivingCampYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date")
    .eq("year", year)
    .gte("arrival_date", today)
    .lte("arrival_date", twoDaysFromNow);

  const arrivingUserIds = arrivingCampYears?.map((cy) => cy.user_id) ?? [];
  const arrivalDateMap = new Map(arrivingCampYears?.map((cy) => [cy.user_id, cy.arrival_date]) ?? []);

  const { data: arrivingProfiles } =
    arrivingUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, email, phone")
          .in("role", ["member", "admin", "super_admin"])
          .in("id", arrivingUserIds)
      : { data: [] };

  const arrivingMembers = (arrivingProfiles ?? []).map((p) => ({
    ...p,
    arrival_date: arrivalDateMap.get(p.id) ?? null,
  }));

  // Get required documents for this year
  const { data: requiredDocs } = await supabase
    .from("documents")
    .select("id, name")
    .eq("document_type", "required")
    .eq("is_active", true)
    .eq("year", year);

  // Get signatures for arriving members
  const arrivingIds = arrivingMembers?.map((m) => m.id) || [];
  const { data: signatures } = await supabase
    .from("document_signatures")
    .select("document_id, user_id")
    .in("user_id", arrivingIds.length > 0 ? arrivingIds : ["00000000-0000-0000-0000-000000000000"]);

  // Build liability alerts
  const signatureSet = new Set(signatures?.map((s) => `${s.user_id}:${s.document_id}`) || []);
  const liabilityAlerts = (arrivingMembers || [])
    .map((member) => {
      const unsignedDocs = (requiredDocs || [])
        .filter((doc) => !signatureSet.has(`${member.id}:${doc.id}`))
        .map((doc) => doc.name);

      if (unsignedDocs.length === 0) return null;

      // arrival_date is guaranteed by the query filter above
      const arrivalDateStr = member.arrival_date;
      if (!arrivalDateStr) return null;

      const arrivalDate = new Date(arrivalDateStr);
      const todayDate = new Date(today);
      const daysUntil = Math.ceil((arrivalDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

      return {
        user_id: member.id,
        name: member.name,
        email: member.email,
        phone: member.phone,
        arrival_date: arrivalDateStr,
        days_until_arrival: daysUntil,
        urgency: daysUntil === 0 ? "arriving_today" : daysUntil === 1 ? "arriving_tomorrow" : "arriving_soon",
        unsigned_documents: unsignedDocs,
      };
    })
    .filter(Boolean) as {
    user_id: string;
    name: string;
    email: string;
    phone: string | null;
    arrival_date: string;
    days_until_arrival: number;
    urgency: "arriving_today" | "arriving_tomorrow" | "arriving_soon";
    unsigned_documents: string[];
  }[];

  // Get members with no shifts (shift gap members)
  // First get camp years with both dates set
  const { data: campYearsWithDates } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", year)
    .not("arrival_date", "is", null)
    .not("departure_date", "is", null);

  const campYearUserIds = campYearsWithDates?.map((cy) => cy.user_id) ?? [];
  const campYearDateMap = new Map(
    campYearsWithDates?.map((cy) => [
      cy.user_id,
      { arrival_date: cy.arrival_date, departure_date: cy.departure_date },
    ]) ?? [],
  );

  const { data: activeProfilesRaw } =
    campYearUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, email, phone")
          .in("role", ["member", "admin", "super_admin"])
          .eq("status", "active")
          .in("id", campYearUserIds)
      : { data: [] };

  const activeMembers2 = (activeProfilesRaw ?? []).map((p) => ({
    ...p,
    arrival_date: campYearDateMap.get(p.id)?.arrival_date ?? null,
    departure_date: campYearDateMap.get(p.id)?.departure_date ?? null,
  }));

  const activeIds = activeMembers2?.map((m) => m.id) || [];
  const { data: shiftSignups } = await supabase
    .from("shift_signups")
    .select("user_id")
    .in("user_id", activeIds.length > 0 ? activeIds : ["00000000-0000-0000-0000-000000000000"])
    .neq("status", "cancelled");

  const usersWithShifts = new Set(shiftSignups?.map((s) => s.user_id) || []);
  const shiftGapMembers = (activeMembers2 || [])
    .filter((m) => !usersWithShifts.has(m.id))
    .filter((m) => m.arrival_date && m.departure_date) // Already filtered by query, but TypeScript needs this
    .map((m) => {
      // Dates are guaranteed non-null by the filter above and the query constraints
      const arrivalDate = m.arrival_date as string;
      const departureDate = m.departure_date as string;
      return {
        user_id: m.id,
        name: m.name ?? "Unknown",
        email: m.email,
        phone: m.phone,
        arrival_date: arrivalDate,
        departure_date: departureDate,
        days_attending: Math.ceil(
          (new Date(departureDate).getTime() - new Date(arrivalDate).getTime()) / (1000 * 60 * 60 * 24),
        ),
      };
    });

  const stats = {
    totalHeadcount,
    memberCount: memberCount || 0,
    adminCount: adminCount || 0,
    pendingApplications: pendingApplications || 0,
    totalCollected,
    unpaidMembers: unpaidCount,
    documentCompletion,
    upcomingShifts: upcomingShifts || 0,
  };

  const statusBadgeClass: Record<string, string> = {
    pending: "bg-yellow-100 text-yellow-800",
    approved: "bg-green-100 text-green-800",
    rejected: "bg-red-100 text-red-800",
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl text-base-content">Admin Dashboard</h1>

      <AdminStats stats={stats} />

      {/* Liability Alerts */}
      {liabilityAlerts.length > 0 && <LiabilityAlerts alerts={liabilityAlerts} />}

      {/* Shift Gap Members */}
      {shiftGapMembers.length > 0 && <ShiftGapMembers members={shiftGapMembers} />}

      {/* Unpaid Members */}
      {unpaidCount > 0 && (
        <UnpaidMembers
          members={(unpaidMembers ?? []).map((m) => ({
            user_id: m.user_id ?? "",
            name: m.name ?? "Unknown",
            email: m.email ?? "",
            member_status: m.member_status ?? "pending",
            total_paid: m.total_paid ?? 0,
            balance: 0,
          }))}
          actions={{
            sendNudge: sendPaymentNudge,
            sendBulkNudge: sendBulkPaymentNudge,
          }}
        />
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Recent Applications */}
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b p-6">
            <h2 className="font-semibold text-base-content text-lg">Recent Applications</h2>
          </div>
          <div className="p-6">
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
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b p-6">
            <h2 className="font-semibold text-base-content text-lg">Quick Actions</h2>
          </div>
          <div className="space-y-2 p-6">
            <Link
              href="/admin/email"
              className="block rounded-lg border border-base-300 bg-gray-50 p-3 transition-colors hover:bg-gray-100"
            >
              <p className="font-medium text-base-content">Send Broadcast</p>
              <p className="text-base-content/60 text-sm">Email all members</p>
            </Link>
            <Link
              href="/admin/shifts"
              className="block rounded-lg border border-base-300 bg-gray-50 p-3 transition-colors hover:bg-gray-100"
            >
              <p className="font-medium text-base-content">Manage Shifts</p>
              <p className="text-base-content/60 text-sm">View and create shifts</p>
            </Link>
            <Link
              href="/admin/payments"
              className="block rounded-lg border border-base-300 bg-gray-50 p-3 transition-colors hover:bg-gray-100"
            >
              <p className="font-medium text-base-content">Payment Overview</p>
              <p className="text-base-content/60 text-sm">Track collections</p>
            </Link>
          </div>
        </div>
      </div>

      {/* Push Notification Opt-In */}
      <OneSignalSubscribe />
    </div>
  );
}
