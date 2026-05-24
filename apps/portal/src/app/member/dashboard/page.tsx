import { Suspense } from "react";

import { requireOrgContext } from "@playa-os/portal-auth/context";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";

import { MeetingsSection } from "./sections/meetings-section";
import { NeedsAttentionSection } from "./sections/needs-attention-section";
import { ProfileSection } from "./sections/profile-section";
import { ReadinessSection } from "./sections/readiness-section";
import { StatusCardsSection } from "./sections/status-cards-section";

function HeroSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="overflow-hidden rounded-xl bg-base-200 p-6">
        <div className="space-y-3">
          <div className="h-8 w-64 rounded bg-base-300" />
          <div className="h-4 w-40 rounded bg-base-300" />
          <div className="flex gap-2 pt-2">
            <div className="h-10 w-28 rounded bg-base-300" />
            <div className="h-10 w-28 rounded bg-base-300" />
          </div>
        </div>
      </div>
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div className="grid animate-pulse grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
        <div key={`card-skeleton-${i}`} className="card bg-base-100 shadow-sm">
          <div className="card-body space-y-3">
            <div className="h-4 w-20 rounded bg-base-200" />
            <div className="h-8 w-32 rounded bg-base-200" />
            <div className="h-4 w-24 rounded bg-base-200" />
          </div>
        </div>
      ))}
    </div>
  );
}

function MeetingsSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-6 w-48 rounded bg-base-200" />
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
            key={`meeting-skeleton-${i}`}
            className="flex items-center justify-between rounded-lg border border-base-300 p-4"
          >
            <div className="space-y-2">
              <div className="h-5 w-40 rounded bg-base-200" />
              <div className="h-4 w-28 rounded bg-base-200" />
            </div>
            <div className="h-8 w-20 rounded bg-base-200" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ReadinessSkeleton() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-3">
          <div className="h-6 w-48 rounded bg-base-200" />
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
              <div key={`readiness-skeleton-${i}`} className="flex items-center gap-3">
                <div className="h-5 w-5 rounded-full bg-base-200" />
                <div className="h-4 w-48 rounded bg-base-200" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-3">
          <div className="h-6 w-40 rounded bg-base-200" />
          <div className="h-4 w-64 rounded bg-base-200" />
          <div className="h-10 rounded bg-base-200" />
        </div>
      </div>
    </div>
  );
}

export default async function DashboardPage() {
  // Validate auth early — sections fetch their own data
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
