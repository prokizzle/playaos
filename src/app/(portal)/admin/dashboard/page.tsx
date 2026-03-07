import Link from "next/link";

import { and, eq, gte, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import { Check } from "lucide-react";

import { LiabilityAlerts } from "@/components/admin/liability-alerts";
import { OnboardingChecklist } from "@/components/admin/onboarding-checklist";
import { ShiftGapMembers } from "@/components/admin/shift-gap-members";
import { UnpaidMembers } from "@/components/admin/unpaid-members";
import { AdminStats } from "@/components/dashboard/admin-stats";
import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  applications,
  documentSignatures,
  documents,
  duesSummary,
  memberCampYears,
  memberDuesStatus,
  profiles,
  shiftSignups,
  shifts,
} from "@/lib/drizzle/schema/schema";
import { getOnboardingProgress } from "@/lib/onboarding/progress";

import { sendBulkPaymentNudge, sendPaymentNudge } from "../dues/actions";
import { dismissOnboarding } from "./onboarding-actions";

export default async function AdminDashboardPage() {
  const { orgId } = await requireOrgContext();
  const onboarding = await getOnboardingProgress(orgId);
  const year = new Date().getFullYear();

  // Get headcount breakdown (active members and admins attending this year)
  const [memberCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), eq(profiles.role, "member")));

  const [adminCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(profiles)
    .where(
      and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), inArray(profiles.role, ["admin", "super_admin"])),
    );

  const memberCount = Number(memberCountRow?.count ?? 0);
  const adminCount = Number(adminCountRow?.count ?? 0);
  const totalHeadcount = memberCount + adminCount;

  const [pendingAppsRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(applications)
    .where(and(eq(applications.orgId, orgId), eq(applications.status, "pending"), eq(applications.year, year)));

  const pendingApplications = Number(pendingAppsRow?.count ?? 0);

  // Get dues stats from summary view
  const duesSummaryRows = await db
    .select({ totalCollected: duesSummary.totalCollected })
    .from(duesSummary)
    .where(eq(duesSummary.year, year));

  const totalCollected = duesSummaryRows.reduce((sum, s) => sum + Number(s.totalCollected ?? 0), 0);

  // Get members who haven't paid base dues (full data for nudge component)
  const unpaidMembers = await db
    .select({
      userId: memberDuesStatus.userId,
      name: memberDuesStatus.name,
      email: memberDuesStatus.email,
      memberStatus: memberDuesStatus.memberStatus,
      totalPaid: memberDuesStatus.totalPaid,
    })
    .from(memberDuesStatus)
    .where(eq(memberDuesStatus.hasPaidBaseDues, false));

  const unpaidCount = unpaidMembers.length;

  // Get document completion
  const docsWithSignatureCounts = await db
    .select({
      id: documents.id,
      signedCount: sql<number>`(SELECT COUNT(*) FROM document_signatures ds WHERE ds.document_id = ${documents.id})`,
    })
    .from(documents)
    .where(
      and(
        eq(documents.orgId, orgId),
        eq(documents.documentType, "required"),
        eq(documents.isActive, true),
        eq(documents.year, year),
      ),
    );

  const totalSignatures = docsWithSignatureCounts.reduce((sum, d) => sum + Number(d.signedCount ?? 0), 0);
  const expectedSignatures = docsWithSignatureCounts.length * totalHeadcount;
  const documentCompletion = expectedSignatures > 0 ? Math.round((totalSignatures / expectedSignatures) * 100) : 0;

  // Get upcoming shifts count
  const [upcomingShiftsRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(shifts)
    .where(
      and(
        eq(shifts.orgId, orgId),
        eq(shifts.year, year),
        gte(shifts.shiftDate, new Date().toISOString().split("T")[0]),
      ),
    );

  const upcomingShifts = Number(upcomingShiftsRow?.count ?? 0);

  // Get recent applications
  const recentApps = await db.query.applications.findMany({
    where: and(eq(applications.orgId, orgId), eq(applications.year, year)),
    orderBy: (a, { desc }) => [desc(a.submittedAt)],
    limit: 5,
    with: {
      profile: {
        columns: { name: true, email: true },
      },
    },
  });

  // Get liability alerts (members arriving soon without signed waivers)
  const today = new Date().toISOString().split("T")[0];
  const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

  // Get arriving members from member_camp_years joined with profiles
  const arrivingCampYears = await db
    .select({ userId: memberCampYears.userId, arrivalDate: memberCampYears.arrivalDate })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        gte(memberCampYears.arrivalDate, today),
        lte(memberCampYears.arrivalDate, twoDaysFromNow),
      ),
    );

  const arrivingUserIds = arrivingCampYears.map((cy) => cy.userId);
  const arrivalDateMap = new Map(arrivingCampYears.map((cy) => [cy.userId, cy.arrivalDate]));

  const arrivingProfiles =
    arrivingUserIds.length > 0
      ? await db
          .select({ id: profiles.id, name: profiles.name, email: profiles.email, phone: profiles.phone })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["member", "admin", "super_admin"]),
              inArray(profiles.id, arrivingUserIds),
            ),
          )
      : [];

  const arrivingMembers = arrivingProfiles.map((p) => ({
    ...p,
    arrival_date: arrivalDateMap.get(p.id) ?? null,
  }));

  // Get required documents for this year
  const requiredDocs = await db
    .select({ id: documents.id, name: documents.name })
    .from(documents)
    .where(
      and(
        eq(documents.orgId, orgId),
        eq(documents.documentType, "required"),
        eq(documents.isActive, true),
        eq(documents.year, year),
      ),
    );

  // Get signatures for arriving members
  const arrivingIds = arrivingMembers.map((m) => m.id);
  const signatures =
    arrivingIds.length > 0
      ? await db
          .select({ documentId: documentSignatures.documentId, userId: documentSignatures.userId })
          .from(documentSignatures)
          .where(inArray(documentSignatures.userId, arrivingIds))
      : [];

  // Build liability alerts
  const signatureSet = new Set(signatures.map((s) => `${s.userId}:${s.documentId}`));
  const liabilityAlerts = arrivingMembers
    .map((member) => {
      const unsignedDocs = requiredDocs
        .filter((doc) => !signatureSet.has(`${member.id}:${doc.id}`))
        .map((doc) => doc.name ?? "");

      if (unsignedDocs.length === 0) return null;

      const arrivalDateStr = member.arrival_date;
      if (!arrivalDateStr) return null;

      const arrivalDate = new Date(arrivalDateStr);
      const todayDate = new Date(today);
      const daysUntil = Math.ceil((arrivalDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

      return {
        user_id: member.id,
        name: member.name ?? "",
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
  const campYearsWithDates = await db
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        isNotNull(memberCampYears.arrivalDate),
        isNotNull(memberCampYears.departureDate),
      ),
    );

  const campYearUserIds = campYearsWithDates.map((cy) => cy.userId);
  const campYearDateMap = new Map(
    campYearsWithDates.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
  );

  const activeProfilesRaw =
    campYearUserIds.length > 0
      ? await db
          .select({ id: profiles.id, name: profiles.name, email: profiles.email, phone: profiles.phone })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["member", "admin", "super_admin"]),
              eq(profiles.status, "active"),
              inArray(profiles.id, campYearUserIds),
            ),
          )
      : [];

  const activeMembers2 = activeProfilesRaw.map((p) => ({
    ...p,
    arrival_date: campYearDateMap.get(p.id)?.arrival_date ?? null,
    departure_date: campYearDateMap.get(p.id)?.departure_date ?? null,
  }));

  const activeIds = activeMembers2.map((m) => m.id);
  const memberShiftSignups =
    activeIds.length > 0
      ? await db
          .select({ userId: shiftSignups.userId })
          .from(shiftSignups)
          .where(and(inArray(shiftSignups.userId, activeIds), ne(shiftSignups.status, "cancelled")))
      : [];

  const usersWithShifts = new Set(memberShiftSignups.map((s) => s.userId));
  const shiftGapMembers = activeMembers2
    .filter((m) => !usersWithShifts.has(m.id))
    .filter((m) => m.arrival_date && m.departure_date)
    .map((m) => {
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
    memberCount,
    adminCount,
    pendingApplications,
    totalCollected,
    unpaidMembers: unpaidCount,
    documentCompletion,
    upcomingShifts,
  };

  const statusBadgeClass: Record<string, string> = {
    pending: "bg-yellow-100 text-yellow-800",
    approved: "bg-green-100 text-green-800",
    rejected: "bg-red-100 text-red-800",
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl text-base-content">Admin Dashboard</h1>

      {!onboarding.dismissed && !onboarding.allComplete && (
        <OnboardingChecklist
          items={onboarding.items}
          actions={{
            dismiss: async () => {
              await dismissOnboarding();
            },
          }}
        />
      )}

      {onboarding.allComplete && !onboarding.dismissed && (
        <div className="alert alert-success">
          <Check className="h-5 w-5" />
          <span>You're all set! Your camp is fully configured.</span>
        </div>
      )}

      <AdminStats stats={stats} />

      {/* Liability Alerts */}
      {liabilityAlerts.length > 0 && <LiabilityAlerts alerts={liabilityAlerts} />}

      {/* Shift Gap Members */}
      {shiftGapMembers.length > 0 && <ShiftGapMembers members={shiftGapMembers} />}

      {/* Unpaid Members */}
      {unpaidCount > 0 && (
        <UnpaidMembers
          members={unpaidMembers.map((m) => ({
            user_id: m.userId ?? "",
            name: m.name ?? "Unknown",
            email: m.email ?? "",
            member_status: m.memberStatus ?? "pending",
            total_paid: Number(m.totalPaid ?? 0),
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
                  const profile = app.profile as { name: string | null; email: string } | null;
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
