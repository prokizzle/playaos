import { Suspense } from "react";

import { requireOrgContext } from "@playa-os/portal-auth/context";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { getRequestEventScope } from "@/lib/request-event-scope";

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
  const { profileId, orgId, role } = await requireOrgContext();
  // ADR-132: resolve the scope once (the selected event, or the year's single event, or the annual
  // year) and hand it to every section, so they all read the same event.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);

  if (scope.kind !== "event" && scope.kind !== "annual") {
    // The profile hero is org-wide, so the landing page keeps it; the scoped sections give way to
    // one notice instead of each guessing a year.
    return (
      <div className="space-y-8">
        <Suspense fallback={<HeroSkeleton />}>
          <ProfileSection scope={null} />
        </Suspense>
        <MemberScopeUnavailable scope={scope} action="/member/dashboard" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Suspense fallback={<HeroSkeleton />}>
        <ProfileSection scope={scope} />
      </Suspense>
      <Suspense fallback={<CardsSkeleton />}>
        <StatusCardsSection scope={scope} />
      </Suspense>
      <Suspense fallback={null}>
        <NeedsAttentionSection scope={scope} />
      </Suspense>
      <Suspense fallback={<MeetingsSkeleton />}>
        <MeetingsSection scope={scope} />
      </Suspense>
      <Suspense fallback={<ReadinessSkeleton />}>
        <ReadinessSection scope={scope} />
      </Suspense>
    </div>
  );
}
