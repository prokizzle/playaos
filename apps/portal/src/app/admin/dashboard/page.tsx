import { Suspense } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";

import { SectionSkeleton, StatsRowSkeleton } from "@/components/skeletons";

import { DashboardHeader } from "./sections/dashboard-header";
import { DashboardStats } from "./sections/dashboard-stats";
import { NeedsAttention } from "./sections/needs-attention";
import { OnboardingSection } from "./sections/onboarding-section";

function HeaderSkeleton() {
  return <div className="h-12 animate-pulse rounded-lg bg-base-200" />;
}

export default async function AdminDashboardPage() {
  await requireAdminContext();

  return (
    <div className="space-y-6">
      <Suspense fallback={<HeaderSkeleton />}>
        <DashboardHeader />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <OnboardingSection />
      </Suspense>

      <Suspense fallback={<StatsRowSkeleton count={9} />}>
        <DashboardStats />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <NeedsAttention />
      </Suspense>
    </div>
  );
}
