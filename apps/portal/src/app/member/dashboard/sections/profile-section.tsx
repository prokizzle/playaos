import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { SHIFT_TIMEZONE } from "@playa-os/portal-data/shifts/signup-guards";
import { and, eq } from "drizzle-orm";

import { ProfileCard } from "@/components/dashboard/profile-card";
import { getGravatarUrl } from "@/lib/gravatar";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import { HeroWelcome } from "../components/hero-welcome";
import { withSectionBoundary } from "../lib/with-section-boundary";
import { hasPaidBaseDues } from "../queries/dues";
import { daysToGate } from "../selectors/days-to-gate";

/**
 * The profile hero. The profile itself is org-wide, so it renders even when the request has no
 * renderable scope (`scope` null); then it shows no dues prompt and no gate countdown.
 */
export function ProfileSection({ scope }: { scope: RenderableEventScope | null }) {
  return withSectionBoundary("dashboard.member.profile", async () => {
    const { profileId, orgId } = await requireOrgContext();

    const [profile, yearsAttended, hasPaid] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      }),
      getYearsAttended(profileId, orgId),
      scope ? hasPaidBaseDues(profileId, orgId, scope) : null,
    ]);

    if (!profile) redirect("/login");

    const firstName = profile.firstName || profile.name?.split(" ")[0] || "";
    // The gate countdown runs to the rendered event's start, counted in the event's time zone; the
    // annual path has no gate date.
    const days =
      scope?.kind === "event"
        ? daysToGate(scope.event.startDate, new Date(), scope.event.timezone ?? SHIFT_TIMEZONE)
        : null;

    return (
      <>
        <HeroWelcome firstName={firstName} daysToGate={days} hasPaidDues={hasPaid} />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="md:col-span-2">
            <ProfileCard
              name={profile.name ?? ""}
              firstName={firstName}
              playaName={profile.playaName}
              homeCity={profile.homeCity}
              bio={profile.bio}
              yearsAttended={yearsAttended}
              photoUrl={profile.profilePhotoPath}
              gravatarUrl={getGravatarUrl(profile.email, 96, "404")}
            />
          </div>
        </div>
      </>
    );
  });
}
