import Link from "next/link";
import { redirect } from "next/navigation";

import { MapPin, Plane } from "lucide-react";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { Avatar } from "@/components/ui/avatar";
import { logError } from "@/lib/errors/logger";
import { getGravatarUrl } from "@/lib/gravatar";
import { getMemberDuesStatus } from "@/lib/payments/member-dues-status";
import { type DirectoryEntry, getPlayaos } from "@/lib/playaos";
import { type EventSelectionScope, hrefInScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope, serverYearForScope } from "@/lib/playaos/member-page-scope";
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

/** The viewer's directory access and, under a selected event, which event the list is for. */
type DirectoryAccess =
  | { kind: "pick" }
  | {
      kind: "ready";
      allowed: boolean;
      scope?: EventSelectionScope;
      eventName?: string;
      /**
       * Under a selected event, the year the server resolves for that scope (playa-0i3qp.11.148), so the
       * labels say which event's attendance they show, never the clock year.
       */
      year?: number;
      /** PlayaOS: the campers, read in the same scope as the gate. Legacy reads them after the gate. */
      regularMembers?: DirectoryEntry[];
    };

interface DirectoryQuery {
  search: string | undefined;
  attendingOnly: boolean;
}

/**
 * PlayaOS: the dues gate and the campers, both in the shell's selected event (playa-0i3qp.11.140).
 * Dues are paid per event, so the gate reads the dashboard in that event; an admin skips the gate as
 * before. The campers are read inside the same load, so a refused remembered pair falls back for the
 * list too, never only for the gate. Under an event `GET /members` lists that event's participants
 * (the portal's rule since #2359). Without a selection the requests are main's.
 */
async function loadPlayaosAccess({ search, attendingOnly }: DirectoryQuery): Promise<DirectoryAccess> {
  const { domains, member } = await requirePlayaosMember();
  const isAdmin = member.role === "admin" || member.role === "super_admin";
  const loaded = await loadInSelectedScope(domains, async (scope) => {
    const allowed = isAdmin || (await domains.memberPortal.getDashboard(scope)).onboardingStatus.pay_dues;
    if (!allowed) return { allowed };
    const regularMembers = await domains.members.listDirectory({
      search,
      attendingOnly,
      role: "member",
      ...(scope ? { scope } : {}),
    });
    if (!scope) return { allowed, regularMembers };
    const [events, year] = await Promise.all([
      domains.memberPortal.listPublishedEvents(),
      serverYearForScope(domains, scope),
    ]);
    return { allowed, regularMembers, eventName: events.find((row) => row.id === scope.eventId)?.name, year };
  });
  if (loaded.kind === "pick") return { kind: "pick" };
  return { kind: "ready", ...loaded.value, scope: loaded.scope };
}

export default async function DirectoryPage(props: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  const searchParams = await props.searchParams;
  const search = searchParams.q;
  const attendingOnly = searchParams.filter === "attending";
  const access = await (async (): Promise<DirectoryAccess> => {
    if (globalBackend() === "playaos") return loadPlayaosAccess({ search, attendingOnly });
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");
    if (await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES)) return { kind: "ready", allowed: true };
    const duesStatusResult = await getMemberDuesStatus(supabase, user.id);
    if (duesStatusResult.error)
      logError(duesStatusResult.error, { action: "directory.viewerDuesStatus", userId: user.id });
    return { kind: "ready", allowed: duesStatusResult.data?.has_paid_base_dues === true };
  })();

  if (access.kind === "pick") return <ScopeReloadNotice />;
  // Every view of a selected event, the dues gate included, renders inside the shell-scope check
  // (#2522 review, r4563613115): a page read for another event than the shell shows reloads.
  return (
    <ShellScopeMatch scope={access.scope}>
      {access.allowed ? await directoryList(access, searchParams) : directoryDuesGate(access.scope)}
    </ShellScopeMatch>
  );
}

/**
 * The dues gate: the directory opens after the camp investment is paid. The payment link keeps the
 * event whose dues were checked (#2522 review, r4563980042): a non-participant viewing an event does
 * not have it remembered, so a bare link could open another event's payment page.
 */
function directoryDuesGate(scope: EventSelectionScope | undefined) {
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
            <Link href={hrefInScope("/member/pay-dues", scope)} className="btn btn-primary">
              Pay camp investment
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The directory itself, for a viewer past the gate, in the scope the access was read for. */
async function directoryList(
  access: Extract<DirectoryAccess, { kind: "ready" }>,
  searchParams: { q?: string; filter?: string },
) {
  const { scope, eventName } = access;
  const search = searchParams.q;
  const attendingOnly = searchParams.filter === "attending";

  // Under a selected event, `isAttendingThisYear` is attendance in that event, so the labels name the
  // event and the server's year for it (playa-0i3qp.11.148). Without one they stay as on main.
  const currentYear = access.year ?? new Date().getFullYear();
  const attendingLabel = scope ? (eventName ?? String(currentYear)) : String(currentYear);

  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }
  const playaos = getPlayaos(memberToken);

  // One domain operation per query: the regular campers, and the council block
  // (hidden while searching, as before). Years attended + this year's attendance
  // ride on each row — no separate camp-year read. PlayaOS read the campers with the gate, in the
  // selected scope; the council is the camp's, so it stays unscoped.
  const [regularMembers, adminProfiles] = await Promise.all([
    access.regularMembers ?? playaos.members.listDirectory({ search, attendingOnly, role: "member" }),
    search ? Promise.resolve<DirectoryEntry[]>([]) : playaos.members.listDirectory({ role: "admin" }),
  ]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Camp Directory</h1>
        <p className="text-base-content/60">
          {scope ? `Campmates taking part in ${eventName ?? "the selected event"}` : "Find your fellow campmates"}
        </p>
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
                  <Link
                    href={hrefInScope(`/member/directory/${admin.id}`, scope)}
                    className="flex items-center gap-3 hover:opacity-80"
                  >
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
          {/* A search reloads this page: it stays in the event the list was read for. */}
          {scope && <input type="hidden" name="eventId" value={scope.eventId} />}
          {scope?.year !== undefined && <input type="hidden" name="year" value={scope.year} />}
          <input
            name="q"
            placeholder="Search by name..."
            defaultValue={searchParams.q}
            className="input input-bordered w-full"
          />
        </form>
        <div className="flex gap-2">
          <a
            href={hrefInScope("/member/directory", scope)}
            className={`rounded-md px-3 py-2 text-sm ${
              !searchParams.filter ? "bg-primary text-primary-content" : "bg-base-200"
            }`}
          >
            All
          </a>
          <a
            href={hrefInScope("/member/directory?filter=attending", scope)}
            className={`rounded-md px-3 py-2 text-sm ${
              searchParams.filter === "attending" ? "bg-primary text-primary-content" : "bg-base-200"
            }`}
          >
            Attending {attendingLabel}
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
              href={hrefInScope(`/member/directory/${member.id}`, scope)}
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
