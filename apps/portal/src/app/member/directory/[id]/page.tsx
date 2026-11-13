import Link from "next/link";
import { notFound } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel } from "@playa-os/db/queries";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getDirectoryAttendance, getDirectoryYearsAttended } from "@playa-os/portal-data/members/directory";
import { Button } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";
import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { getGravatarUrl } from "@/lib/gravatar";
import { redirectWithinMember } from "@/lib/member-redirect";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { getRequestEventScope } from "@/lib/request-event-scope";
import { getScopeTeamNamesByProfile } from "@/lib/scope-team-names";

export default async function MemberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { profileId, orgId, role } = await requireOrgContext();

  // Don't allow viewing your own profile here - redirect to profile page
  if (profileId === id) {
    await redirectWithinMember("/member/profile");
  }

  // The scope this page renders (ADR-132), the same one the directory list used. Never the server clock.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <MemberScopeUnavailable scope={scope} action="/member/directory" />
      </div>
    );
  }

  const [member, attendance, yearsAttended] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(
        eq(profiles.id, id),
        inArray(profiles.role, ["member", "admin", "super_admin"]),
        eq(profiles.orgId, orgId),
        eq(profiles.isTestAccount, false),
      ),
    }),
    getDirectoryAttendance(orgId, scope, id),
    getDirectoryYearsAttended(orgId, id),
  ]);

  if (!member) {
    notFound();
  }

  const teamNames = await getScopeTeamNamesByProfile(orgId, scope, [member.id]);
  const attending = attendance.get(member.id);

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
        isAttendingThisYear={attending !== undefined}
        attendingLabel={`Attending ${scope.kind === "event" ? scope.event.name : scope.year}`}
        yearJoined={member.yearJoined}
        yearsAttended={yearsAttended.get(member.id) ?? []}
        arrivalDate={attending?.arrivalDate ?? null}
        departureDate={attending?.departureDate ?? null}
        socialMedia={socialMedia}
        showSocialsInDirectory={showSocials}
      />
    </div>
  );
}
