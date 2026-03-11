import Image from "next/image";
import { redirect } from "next/navigation";

import { and, eq } from "drizzle-orm";

import { ProfileCard } from "@/components/dashboard/profile-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { getLogoProps } from "@/lib/cms/site-settings";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getYearsAttended } from "@/lib/queries/camp-years";

export async function ProfileSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();

    const logo = getLogoProps();
    const [profile, yearsAttended] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      }),
      getYearsAttended(profileId, orgId),
    ]);

    if (!profile) redirect("/login");

    return (
      <>
        <div className="flex items-center justify-between overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
          <div>
            <h1 className="font-bold text-3xl">Welcome back, {(profile.name || "").split(" ")[0]}!</h1>
            <p className="text-base-content/60">Here&apos;s your camp status</p>
          </div>
          <Image
            src={logo.src}
            alt={logo.alt}
            width={1800}
            height={1800}
            className="hidden h-32 w-32 object-contain sm:block lg:h-40 lg:w-40"
          />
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
            />
          </div>
        </div>
      </>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.profile" });
    return null;
  }
}
