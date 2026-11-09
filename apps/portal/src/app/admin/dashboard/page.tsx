import { Suspense } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { SectionSkeleton, StatsRowSkeleton } from "@/components/skeletons";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { DashboardHeader } from "./sections/dashboard-header";
import { DashboardStats } from "./sections/dashboard-stats";
import { NeedsAttention } from "./sections/needs-attention";
import { OnboardingSection } from "./sections/onboarding-section";

function HeaderSkeleton() {
  return <div className="h-12 animate-pulse rounded-lg bg-base-200" />;
}

export default async function AdminDashboardPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: resolve the scope once (the selected event, the year's single event, or the annual
  // year) and hand it to every scoped section. The clock is never consulted.
  // gate: requireAdminContext() above admitted the caller, delegates included.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");

  if (scope.kind !== "event" && scope.kind !== "annual") {
    // The greeting and the onboarding checklist are org-wide, so they stay; the scoped counts give way.
    return (
      <div className="space-y-6">
        <Suspense fallback={<HeaderSkeleton />}>
          <DashboardHeader scope={null} />
        </Suspense>
        <Suspense fallback={<SectionSkeleton />}>
          <OnboardingSection scope={null} />
        </Suspense>
        <AdminScopeUnavailable scope={scope} action="/admin/dashboard" feature="dashboard stats" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Suspense fallback={<HeaderSkeleton />}>
        <DashboardHeader scope={scope} />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <OnboardingSection scope={scope} />
      </Suspense>

      <Suspense fallback={<StatsRowSkeleton count={9} />}>
        <DashboardStats scope={scope} />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <NeedsAttention scope={scope} />
      </Suspense>
    </div>
  );
}
