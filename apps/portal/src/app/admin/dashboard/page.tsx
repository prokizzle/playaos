import { Suspense } from "react";

import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { CardSection } from "@playa-os/portal-ui/ui/card-section";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";

import { ActivityFeed } from "./sections/activity-feed";
import { DashboardStats } from "./sections/dashboard-stats";
import { NeedsAttention } from "./sections/needs-attention";
import { OnboardingSection } from "./sections/onboarding-section";
import { RecentAppsSection } from "./sections/recent-apps-section";
import { WelcomeBanner } from "./sections/welcome-banner";

function StatsSkeleton() {
  return (
    <div className="grid animate-pulse grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
      {Array.from({ length: 6 }).map((_, i) => (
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

function BannerSkeleton() {
  return <div className="h-32 animate-pulse rounded-xl bg-base-200" />;
}

export default async function AdminDashboardPage() {
  await requireAdminContext();

  return (
    <div className="container space-y-6 py-6">
      <Suspense fallback={<SectionSkeleton />}>
        <OnboardingSection />
      </Suspense>

      <Suspense fallback={<BannerSkeleton />}>
        <WelcomeBanner />
      </Suspense>

      <Suspense fallback={<StatsSkeleton />}>
        <DashboardStats />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <NeedsAttention />
      </Suspense>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Suspense fallback={<SectionSkeleton />}>
            <RecentAppsSection />
          </Suspense>
        </div>
        <Suspense fallback={<SectionSkeleton />}>
          <ActivityFeed />
        </Suspense>
      </div>

      <CardSection title="Quick Actions">
        <div className="space-y-2">
          <Link href="/admin/email" className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300">
            <p className="font-medium text-base-content">Send Broadcast</p>
            <p className="text-base-content/60 text-sm">Email all members</p>
          </Link>
          <Link href="/admin/shifts" className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300">
            <p className="font-medium text-base-content">Manage Shifts</p>
            <p className="text-base-content/60 text-sm">View and create shifts</p>
          </Link>
          <Link href="/admin/payments" className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300">
            <p className="font-medium text-base-content">Payment Overview</p>
            <p className="text-base-content/60 text-sm">Track collections</p>
          </Link>
        </div>
      </CardSection>

      <OneSignalSubscribe />
    </div>
  );
}
