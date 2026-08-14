import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { getCampYear, getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { Button } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";
import { getGravatarUrl } from "@/lib/gravatar";

export default async function MemberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { profileId, orgId } = await requireOrgContext();

  // Don't allow viewing your own profile here - redirect to profile page
  if (profileId === id) {
    redirect("/member/profile");
  }

  const currentYear = new Date().getFullYear();

  // Fetch profile and camp year data in parallel
  const [member, campYear, yearsAttended] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(
        eq(profiles.id, id),
        inArray(profiles.role, ["member", "admin", "super_admin"]),
        eq(profiles.orgId, orgId),
        eq(profiles.isTestAccount, false),
      ),
    }),
    getCampYear(id, currentYear, orgId),
    getYearsAttended(id, orgId),
  ]);

  if (!member) {
    notFound();
  }

  // admin_teams is scoped to the org's active camp year, not the server calendar year.
  const adminTeamYear = await getActiveCampYear(orgId);
  const teamNames = await getAdminTeamNamesByProfile(orgId, adminTeamYear, [member.id]);

  const gravatarUrl = getGravatarUrl(member.email, 256);
  const nameParts = (member.name || "").trim().split(/\s+/);
  const shortName =
    nameParts.length <= 1 ? nameParts[0] || "Unknown" : `${nameParts[0]} ${nameParts[nameParts.length - 1][0]}.`;
  const preference = member.directoryNameDisplay ?? "name";
  const displayName =
    preference === "playa_name"
      ? member.playaName?.trim() || shortName
      : preference === "both"
        ? member.playaName?.trim()
          ? `${shortName} "${member.playaName.trim()}"`
          : shortName
        : shortName;

  const socialMedia = (member.socialMedia ?? {}) as {
    instagram?: string;
    twitter?: string;
    tiktok?: string;
    facebook?: string;
  };
  const showSocials = member.showSocialsInDirectory === true;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Back link */}
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link href="/member/directory">
          <ArrowLeft className="h-4 w-4" />
          Back to Directory
        </Link>
      </Button>

      <DirectoryProfileCard
        name={displayName}
        profilePhotoPath={member.profilePhotoPath}
        gravatarUrl={gravatarUrl}
        bio={member.bio}
        homeCity={member.homeCity}
        adminTitle={formatAdminTeamLabel(teamNames.get(member.id))}
        role={member.role}
        customFields={member.customFields as Record<string, unknown> | null}
        isAttendingThisYear={campYear !== null && campYear !== undefined}
        yearJoined={member.yearJoined}
        yearsAttended={yearsAttended}
        arrivalDate={campYear?.arrivalDate ?? null}
        departureDate={campYear?.departureDate ?? null}
        socialMedia={socialMedia}
        showSocialsInDirectory={showSocials}
      />
    </div>
  );
}
