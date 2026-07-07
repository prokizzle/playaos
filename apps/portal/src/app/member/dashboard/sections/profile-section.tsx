import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { and, eq } from "drizzle-orm";

import { ProfileCard } from "@/components/dashboard/profile-card";
import { getGravatarUrl } from "@/lib/gravatar";

import { HeroWelcome } from "../components/hero-welcome";
import { withSectionBoundary } from "../lib/with-section-boundary";
import { hasPaidBaseDues } from "../queries/dues";
import { daysToGate } from "../selectors/days-to-gate";

export function ProfileSection() {
  return withSectionBoundary("dashboard.member.profile", async () => {
    const { profileId, orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [profile, yearsAttended, hasPaid] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      }),
      getYearsAttended(profileId, orgId),
      hasPaidBaseDues(profileId, orgId, year),
    ]);

    if (!profile) redirect("/login");

    const firstName = profile.firstName || profile.name?.split(" ")[0] || "";
    const days = daysToGate(activeYear?.startedAt ?? null, new Date());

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
