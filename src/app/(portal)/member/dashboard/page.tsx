import { Suspense } from "react";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { requireOrgContext } from "@/lib/auth/clerk";

import { MeetingsSection } from "./sections/meetings-section";
import { ProfileSection } from "./sections/profile-section";
import { ReadinessSection } from "./sections/readiness-section";
import { StatusCardsSection } from "./sections/status-cards-section";

function HeroSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="flex items-center justify-between overflow-hidden rounded-xl bg-base-200 p-6">
        <div className="space-y-3">
          <div className="h-8 w-64 rounded bg-base-300" />
          <div className="h-4 w-40 rounded bg-base-300" />
        </div>
        <div className="hidden h-32 w-32 rounded-lg bg-base-300 sm:block" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="h-48 rounded-lg bg-base-200 md:col-span-2" />
      </div>
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div className="grid animate-pulse gap-4 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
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
