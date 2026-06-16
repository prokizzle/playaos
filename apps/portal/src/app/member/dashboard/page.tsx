import { Suspense } from "react";

import { requireOrgContext } from "@playa-os/portal-auth/context";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";

import { MeetingsSection } from "./sections/meetings-section";
import { NeedsAttentionSection } from "./sections/needs-attention-section";
import { ProfileSection } from "./sections/profile-section";
import { ReadinessSection } from "./sections/readiness-section";
import { StatusCardsSection } from "./sections/status-cards-section";
import { CardsSkeleton } from "./skeletons/cards-skeleton";
import { HeroSkeleton } from "./skeletons/hero-skeleton";
import { MeetingsSkeleton } from "./skeletons/meetings-skeleton";
import { ReadinessSkeleton } from "./skeletons/readiness-skeleton";

export default async function DashboardPage() {
  // Validate auth early — sections fetch their own data via withSectionBoundary.
  await requireOrgContext();

  return (
    <div className="space-y-8">
      <Suspense fallback={<HeroSkeleton />}>
        <ProfileSection />
      </Suspense>
      <Suspense fallback={<CardsSkeleton />}>
        <StatusCardsSection />
      </Suspense>
      <Suspense fallback={null}>
        <NeedsAttentionSection />
      </Suspense>
      <Suspense fallback={<MeetingsSkeleton />}>
        <MeetingsSection />
      </Suspense>
      <Suspense fallback={<ReadinessSkeleton />}>
        <ReadinessSection />
      </Suspense>
      <OneSignalSubscribe />
    </div>
  );
}
