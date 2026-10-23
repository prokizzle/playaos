import Link from "next/link";
import { redirect } from "next/navigation";

import { MapPin, Plane } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { logError } from "@/lib/errors/logger";
import { getGravatarUrl } from "@/lib/gravatar";
import { getMemberDuesStatus } from "@/lib/payments/member-dues-status";
import { type DirectoryEntry, getPlayaos } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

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

export default async function DirectoryPage(props: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  const searchParams = await props.searchParams;
  const canAccessDirectory = await (async () => {
    if (globalBackend() === "playaos") {
      const { domains, member } = await requirePlayaosMember();
      if (member.role === "admin" || member.role === "super_admin") return true;
      const dashboard = await domains.memberPortal.getDashboard();
      return dashboard.onboardingStatus.pay_dues;
    }
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");
    if (await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES)) return true;
    const duesStatusResult = await getMemberDuesStatus(supabase, user.id);
    if (duesStatusResult.error)
      logError(duesStatusResult.error, { action: "directory.viewerDuesStatus", userId: user.id });
    return duesStatusResult.data?.has_paid_base_dues === true;
  })();

  if (!canAccessDirectory) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="font-bold text-3xl">Camp Directory</h1>
          <p className="text-base-content/60">Find your fellow campmates</p>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body items-center text-center">
            <h2 className="card-title">Complete your camp investment to access the directory</h2>
            <p className="max-w-md text-base-content/60">
              The camp directory is available after you have completed your camp investment. Complete your payment to
              connect with your fellow campmates.
            </p>
            <div className="card-actions mt-4">
              <Link href="/member/pay-dues" className="btn btn-primary">
                Pay camp investment
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentYear = new Date().getFullYear();

  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }
  const playaos = getPlayaos(memberToken);

  const search = searchParams.q;
  const attendingOnly = searchParams.filter === "attending";

  // One domain operation per query: the regular campers, and the council block
  // (hidden while searching, as before). Years attended + this year's attendance
  // ride on each row — no separate camp-year read.
  const [regularMembers, adminProfiles] = await Promise.all([
    playaos.members.listDirectory({ search, attendingOnly, role: "member" }),
    search ? Promise.resolve<DirectoryEntry[]>([]) : playaos.members.listDirectory({ role: "admin" }),
  ]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Camp Directory</h1>
        <p className="text-base-content/60">Find your fellow campmates</p>
      </div>

      {/* Waffle Council Section */}
      {(adminProfiles?.length ?? 0) > 0 && !searchParams.q && (
        <div className="rounded-box bg-base-100 p-6 shadow">
          <div className="mb-6">
            <h2 className="font-semibold text-2xl">Waffle Council</h2>
            <p className="mt-2 text-base-content/60">
              The folks who keep the waffles flowing and the camp running smoothly.
            </p>
          </div>
          <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {(adminProfiles ?? []).map((admin) => {
              const gravatarUrl = getGravatarUrl(admin.email ?? "", 128);
              const displayName = getDirectoryDisplayName(admin.name, admin.playaName, admin.directoryNameDisplay);
              return (
                <li key={admin.id}>
                  <Link href={`/member/directory/${admin.id}`} className="flex items-center gap-3 hover:opacity-80">
                    <Avatar name={admin.name} photoUrl={admin.profilePhotoPath} gravatarUrl={gravatarUrl} size="md" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-semibold text-sm">{displayName}</h4>
                        {admin.is747 && (
                          <span className="badge badge-secondary badge-xs gap-0.5">
                            <Plane className="h-2.5 w-2.5" />
                            747
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Search and Filter */}
      <div className="flex gap-4">
        <form className="flex-1">
          <input
            name="q"
            placeholder="Search by name..."
            defaultValue={searchParams.q}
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
      {(regularMembers?.length ?? 0) > 0 && <h2 className="font-semibold text-xl">Campers</h2>}

      {/* Directory Grid - Regular Members */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {regularMembers?.map((member) => {
          const memberYears = member.yearsAttended;
          const isAttendingThisYear = member.isAttendingThisYear;
          const pastYears = memberYears.filter((y) => y !== currentYear);
          const gravatarUrl = getGravatarUrl(member.email ?? "", 160);
          const displayName = getDirectoryDisplayName(member.name, member.playaName, member.directoryNameDisplay);

          return (
            <Link
              key={member.id}
              href={`/member/directory/${member.id}`}
              className="card bg-base-100 shadow transition-shadow hover:shadow-lg"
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
                    {member.is747 && (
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

      {(!regularMembers || regularMembers.length === 0) && (
        <div className="py-12 text-center text-base-content/60">No members found</div>
      )}
    </div>
  );
}
