import { Suspense } from "react";

import Link from "next/link";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";

import { DashboardStats } from "./sections/dashboard-stats";
import { LiabilitySection } from "./sections/liability-section";
import { OnboardingSection } from "./sections/onboarding-section";
import { RecentAppsSection } from "./sections/recent-apps-section";
import { ShiftGapSection } from "./sections/shift-gap-section";
import { UnpaidSection } from "./sections/unpaid-section";

function StatsSkeleton() {
  return (
    <div className="grid animate-pulse gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
        <div key={`stat-skeleton-${i}`} className="h-24 rounded-lg bg-base-200" />
      ))}
    </div>
  );
}

function SectionSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded bg-base-200" />
      <div className="h-32 rounded-lg bg-base-200" />
    </div>
  );
}

export default async function AdminDashboardPage() {
  await requireOrgContext();

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl text-base-content">Admin Dashboard</h1>

      <Suspense fallback={<SectionSkeleton />}>
        <OnboardingSection />
      </Suspense>

      <Suspense fallback={<StatsSkeleton />}>
        <DashboardStats />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <LiabilitySection />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <ShiftGapSection />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <UnpaidSection />
      </Suspense>

      <div className="grid gap-6 md:grid-cols-2">
        <Suspense fallback={<SectionSkeleton />}>
          <RecentAppsSection />
        </Suspense>

        <SectionCard title="Quick Actions">
          <div className="space-y-2">
            <Link
              href="/admin/email"
              className="block rounded-lg border border-base-300 bg-base-200 p-3 transition-colors hover:bg-base-300"
            >
              <p className="font-medium text-base-content">Send Broadcast</p>
              <p className="text-base-content/60 text-sm">Email all members</p>
            </Link>
            <Link
              href="/admin/shifts"
              className="block rounded-lg border border-base-300 bg-base-200 p-3 transition-colors hover:bg-base-300"
            >
              <p className="font-medium text-base-content">Manage Shifts</p>
              <p className="text-base-content/60 text-sm">View and create shifts</p>
            </Link>
            <Link
              href="/admin/payments"
              className="block rounded-lg border border-base-300 bg-base-200 p-3 transition-colors hover:bg-base-300"
            >
              <p className="font-medium text-base-content">Payment Overview</p>
              <p className="text-base-content/60 text-sm">Track collections</p>
            </Link>
          </div>
        </SectionCard>
      </div>

      <OneSignalSubscribe />
    </div>
  );
}
