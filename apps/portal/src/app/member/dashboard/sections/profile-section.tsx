import Link from "next/link";
import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { memberDuesStatus, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";

import { ProfileCard } from "@/components/dashboard/profile-card";
import { getGravatarUrl } from "@/lib/gravatar";

export async function ProfileSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();

    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [profile, yearsAttended, duesStatusRow] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      }),
      getYearsAttended(profileId, orgId),
      db
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, profileId),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
    ]);

    if (!profile) redirect("/login");

    const hasPaidDues = duesStatusRow?.hasPaidBaseDues === true;

    const daysToGate = (() => {
      if (!activeYear?.startedAt) return null;
      const start = new Date(activeYear.startedAt);
      const now = new Date();
      if (start <= now) return null;
      return Math.ceil((start.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    })();

    return (
      <>
        <div className="flex items-center justify-between overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
          <div>
            <h1 className="font-bold text-3xl">Welcome back, {(profile.name || "").split(" ")[0]}!</h1>
            {daysToGate !== null ? (
              <p className="text-base-content/60">{daysToGate} days to gate</p>
            ) : (
              <p className="text-base-content/60">Here&apos;s your camp status</p>
            )}
            <div className="mt-3 flex gap-2">
              {!hasPaidDues && (
                <Button asChild variant="primary" size="sm">
                  <Link href="/member/pay-dues">Pay Dues</Link>
                </Button>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href="/member/shifts">View Shifts</Link>
              </Button>
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="md:col-span-2">
            <ProfileCard
              name={profile.name ?? ""}
              firstName={profile.firstName || profile.name?.split(" ")[0] || ""}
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
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.profile" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
