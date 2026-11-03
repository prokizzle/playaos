import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel, getAdminTeamNamesByProfile, memberNameSearch } from "@playa-os/db/queries";
import { memberCampYears, memberDuesStatus, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { Avatar } from "@playa-os/portal-ui/ui/avatar";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, eq, inArray } from "drizzle-orm";
import { MapPin, Plane } from "lucide-react";

import { getGravatarUrl } from "@/lib/gravatar";

function getDirectoryDisplayName(name: string | null, playaName: string | null, preference: string | null): string {
  const parts = (name || "").trim().split(/\s+/);
  const shortName = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;

  switch (preference) {
    case "playa_name":
      return playaName?.trim() || shortName;
    case "both":
      return playaName?.trim() ? `${shortName} "${playaName.trim()}"` : shortName;
    default:
      return shortName;
  }
}

export default async function DirectoryPage(props: {
  searchParams: Promise<{ q?: string | string[]; filter?: string | string[] }>;
}) {
  const searchParams = await props.searchParams;
  // A repeated query parameter (?q=a&q=b) arrives as an array; use only a single string value.
  const query = typeof searchParams.q === "string" ? searchParams.q : undefined;
  const { profileId, orgId } = await requireOrgContext();

  // Check if viewer has paid dues (admins always have access)
  const viewerProfile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { role: true },
  });

  const isViewerAdmin = viewerProfile?.role === "admin" || viewerProfile?.role === "super_admin";

  if (!isViewerAdmin) {
    const currentYear = new Date().getFullYear();
    const [duesStatusRow] = await dbAdmin
      .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
      .from(memberDuesStatus)
      .where(
        and(
          eq(memberDuesStatus.userId, profileId),
          eq(memberDuesStatus.orgId, orgId),
          eq(memberDuesStatus.year, currentYear),
        ),
      )
      .limit(1);
    const duesStatus = duesStatusRow ?? null;

    if (!duesStatus?.hasPaidBaseDues) {
      return (
        <div className="space-y-8">
          <div>
            <h1 className="font-bold text-3xl">Camp Directory</h1>
            <p className="text-base-content/60">Find your fellow campmates</p>
          </div>
          <Card>
            <div className="flex flex-col items-center text-center">
              <h2 className="font-semibold text-lg">Pay Your Dues to Access the Directory</h2>
              <p className="mt-2 max-w-md text-base-content/60">
                The camp directory is available after you've paid your camp dues. Complete your payment to connect with
                your fellow campmates.
              </p>
              <div className="mt-4">
                <Button asChild variant="primary">
                  <Link href="/member/pay-dues">Pay Camp Dues</Link>
                </Button>
              </div>
            </div>
          </Card>
        </div>
      );
    }
  }

  const currentYear = new Date().getFullYear();

  // Get all camp year data for year badges and attendance filtering
  const allCampYears = await dbAdmin.query.memberCampYears.findMany({
    where: eq(memberCampYears.orgId, orgId),
    columns: { userId: true, year: true, attendanceResponse: true },
  });
  const attendingThisYearSet = new Set(
    allCampYears
      .filter((cy) => cy.year === currentYear && cy.attendanceResponse === "attending")
      .map((cy) => cy.userId),
  );
  const yearsAttendedMap = new Map<string, number[]>();
  for (const cy of allCampYears) {
    const arr = yearsAttendedMap.get(cy.userId) ?? [];
    arr.push(cy.year);
    yearsAttendedMap.set(cy.userId, arr);
  }

  // Build query conditions — exclude test accounts (Apple reviewer accounts)
  const conditions = [
    inArray(profiles.role, ["member", "admin", "super_admin"]),
    eq(profiles.orgId, orgId),
    eq(profiles.isTestAccount, false),
  ];

  // Apply search filter
  const search = query?.trim();
  if (search) {
    conditions.push(memberNameSearch(profiles.name, search));
  }

  // Apply attending filter
  if (searchParams.filter === "attending") {
    const attendingIds = Array.from(attendingThisYearSet);
    if (attendingIds.length === 0) {
      // No one attending, short-circuit
      conditions.push(eq(profiles.id, "00000000-0000-0000-0000-000000000000"));
    } else {
      conditions.push(inArray(profiles.id, attendingIds));
    }
  }

  const members = await dbAdmin.query.profiles.findMany({
    where: and(...conditions),
    orderBy: [asc(profiles.name)],
  });

  // Separate admins and regular members
  const admins = members.filter((m) => m.role === "admin" || m.role === "super_admin");
  const regularMembers = members.filter((m) => !["admin", "super_admin"].includes(m.role || ""));

  // admin_teams is scoped to the org's active camp year, not the server calendar year.
  const adminTeamYear = await getActiveCampYear(orgId);
  const adminTeamNames = await getAdminTeamNamesByProfile(
    orgId,
    adminTeamYear,
    admins.map((a) => a.id),
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Camp Directory</h1>
        <p className="text-base-content/60">Find your fellow campmates</p>
      </div>

      {/* Camp Leadership Section */}
      {admins.length > 0 && !query && (
        <div className="card border border-base-300 bg-base-100 p-6 shadow-sm">
          <div className="grid gap-8 xl:grid-cols-3">
            <div className="max-w-xl">
              <h2 className="font-semibold text-2xl">Camp Leadership</h2>
              <p className="mt-2 text-base-content/60">The folks who keep camp running smoothly.</p>
            </div>
            <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:col-span-2">
              {admins.map((admin) => {
                const gravatarUrl = getGravatarUrl(admin.email || "", 128);
                const displayName = getDirectoryDisplayName(
                  admin.name,
                  admin.playaName ?? null,
                  admin.directoryNameDisplay ?? null,
                );

                return (
                  <li key={admin.id}>
                    <Link href={`/member/directory/${admin.id}`} className="flex items-center gap-4 hover:opacity-80">
                      <Avatar name={admin.name} photoUrl={admin.profilePhotoPath} gravatarUrl={gravatarUrl} size="md" />
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold">{displayName}</h3>
                          {(admin.customFields as Record<string, unknown> | null)?.is747Alumni === true && (
                            <span className="badge badge-secondary badge-xs gap-0.5">
                              <Plane className="h-2.5 w-2.5" />
                              747
                            </span>
                          )}
                        </div>
                        <p className="font-medium text-primary text-sm">
                          {formatAdminTeamLabel(adminTeamNames.get(admin.id)) ?? "Camp Leadership"}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Search and Filter */}
      <div className="flex gap-4">
        <form className="flex-1">
          <input
            name="q"
            placeholder="Search by name..."
            defaultValue={query}
            className="input input-bordered w-full"
          />
        </form>
        <div className="flex gap-2">
          <a
            href="/member/directory"
            className={`rounded-md px-3 py-2 text-sm ${
              !searchParams.filter ? "bg-primary text-primary-content" : "bg-base-200"
            }`}
          >
            All
          </a>
          <a
            href="/member/directory?filter=attending"
            className={`rounded-md px-3 py-2 text-sm ${
              searchParams.filter === "attending" ? "bg-primary text-primary-content" : "bg-base-200"
            }`}
          >
            Attending {currentYear}
          </a>
        </div>
      </div>

      {/* Campers Section Header */}
      {regularMembers.length > 0 && <h2 className="font-semibold text-xl">Campers</h2>}

      {/* Directory Grid - Regular Members */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {regularMembers.map((member) => {
          const memberYears = yearsAttendedMap.get(member.id) ?? [];
          const isAttendingThisYear = attendingThisYearSet.has(member.id);
          const pastYears = memberYears.filter((y) => y !== currentYear);
          const gravatarUrl = getGravatarUrl(member.email, 160);
          const displayName = getDirectoryDisplayName(
            member.name,
            member.playaName ?? null,
            member.directoryNameDisplay ?? null,
          );

          return (
            <Link
              key={member.id}
              href={`/member/directory/${member.id}`}
              className="card border border-base-300 bg-base-100 shadow-sm transition-shadow hover:shadow-md"
            >
              <div className="card-body pt-6">
                <div className="flex flex-col items-center text-center">
                  <Avatar
                    name={member.name}
                    photoUrl={member.profilePhotoPath}
                    gravatarUrl={gravatarUrl}
                    size="lg"
                    className="mb-4"
                  />
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold">{displayName}</h3>
                    {(member.customFields as Record<string, unknown> | null)?.is747Alumni === true && (
                      <span className="badge badge-secondary badge-xs gap-0.5">
                        <Plane className="h-2.5 w-2.5" />
                        747
                      </span>
                    )}
                  </div>
                  {member.homeCity && (
                    <p className="mt-1 flex items-center gap-1 text-base-content/60 text-xs">
                      <MapPin className="h-3 w-3" />
                      {member.homeCity}
                    </p>
                  )}
                  {/* Year badges */}
                  <div className="mt-2 flex flex-wrap justify-center gap-1">
                    {isAttendingThisYear && <span className="badge badge-primary badge-sm">{currentYear}</span>}
                    {pastYears
                      .sort((a, b) => b - a)
                      .map((year) => (
                        <span key={year} className="badge badge-outline badge-sm">
                          {year}
                        </span>
                      ))}
                    {!isAttendingThisYear && pastYears.length === 0 && (
                      <span className="text-base-content/60 text-sm">New member</span>
                    )}
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {members.length === 0 && <div className="py-12 text-center text-base-content/60">No members found</div>}
    </div>
  );
}
