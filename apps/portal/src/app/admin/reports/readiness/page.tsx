import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  fetchAllMemberReadiness,
  fetchEventMemberReadiness,
  type MemberReadiness,
} from "@playa-os/portal-data/gates/bulk";
import { Button } from "@playaos/ui-kit";
import { AlertTriangle, CheckCircle2, ClipboardList, Filter, Users } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

export const metadata: Metadata = {
  title: "Member Readiness | Reports",
  description: "Track outstanding tasks and readiness for all camp members",
};

function ReadinessBadge({ percent }: { percent: number }) {
  if (percent === 100) {
    return <span className="badge badge-success badge-sm gap-1">100%</span>;
  }
  if (percent >= 75) {
    return <span className="badge badge-warning badge-sm gap-1">{percent}%</span>;
  }
  return <span className="badge badge-error badge-sm gap-1">{percent}%</span>;
}

function GateStatusDot({ status }: { status: "locked" | "unlocked" }) {
  const label = status === "unlocked" ? "Unlocked" : "Locked";
  const color = status === "unlocked" ? "bg-success" : "bg-error";
  return (
    <span role="img" aria-label={label} title={label} className={`inline-block h-2.5 w-2.5 rounded-full ${color}`} />
  );
}

function SummaryCards({ members }: { members: MemberReadiness[] }) {
  const total = members.length;
  const fullyReady = members.filter((m) => m.readinessPercent === 100).length;
  const needsAttention = members.filter((m) => m.readinessPercent < 100).length;
  const critical = members.filter((m) => m.readinessPercent < 50).length;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="card bg-base-100 shadow">
        <div className="card-body py-4">
          <div className="flex items-center gap-3">
            <Users className="h-5 w-5 text-base-content/60" />
            <div>
              <p className="font-bold text-2xl">{total}</p>
              <p className="text-base-content/60 text-xs">Total Members</p>
            </div>
          </div>
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body py-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-success" />
            <div>
              <p className="font-bold text-2xl">{fullyReady}</p>
              <p className="text-base-content/60 text-xs">Fully Ready (100%)</p>
            </div>
          </div>
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body py-4">
          <div className="flex items-center gap-3">
            <ClipboardList className="h-5 w-5 text-warning" />
            <div>
              <p className="font-bold text-2xl">{needsAttention}</p>
              <p className="text-base-content/60 text-xs">Need Attention</p>
            </div>
          </div>
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body py-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-error" />
            <div>
              <p className="font-bold text-2xl">{critical}</p>
              <p className="text-base-content/60 text-xs">Critical (&lt;50%)</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReadinessTable({
  members,
  showOutstandingOnly,
}: {
  members: MemberReadiness[];
  showOutstandingOnly: boolean;
}) {
  const filtered = showOutstandingOnly ? members.filter((m) => m.readinessPercent < 100) : members;

  // Sort: lowest readiness first, then alphabetical
  const sorted = [...filtered].sort((a, b) => {
    if (a.readinessPercent !== b.readinessPercent) return a.readinessPercent - b.readinessPercent;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });

  if (sorted.length === 0) {
    // Disambiguate three empty cases so admins don't see a false-positive
    // "all members ready" when the underlying list is just empty:
    //   - members.length === 0       → no members at all (or no active year, or an event with no participants)
    //   - members.length > 0 + filter → filter masked everything
    //   - members.length > 0 + no filter → genuinely all ready
    const hasNoMembers = members.length === 0;
    const filteredOut = !hasNoMembers && showOutstandingOnly;
    return (
      <div className="card bg-base-100 shadow">
        <div className="card-body items-center py-12 text-center">
          <CheckCircle2 className="h-12 w-12 text-success" />
          {hasNoMembers ? (
            <>
              <p className="font-medium text-lg">No member data to display.</p>
              <p className="text-base-content/60 text-sm">
                No active camp year is configured for this org, or no members are enrolled yet.
              </p>
            </>
          ) : filteredOut ? (
            <>
              <p className="font-medium text-lg">All members are fully ready!</p>
              <p className="text-base-content/60 text-sm">Clear the filter to see all members.</p>
            </>
          ) : (
            <>
              <p className="font-medium text-lg">All members are fully ready!</p>
              <p className="text-base-content/60 text-sm">No outstanding tasks to display.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="overflow-x-auto">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Member</th>
              <th className="text-center">Readiness</th>
              <th className="text-center">Active</th>
              <th className="text-center">Profile</th>
              <th className="text-center">Dates</th>
              <th className="text-center">Shelter</th>
              <th className="text-center">WhatsApp</th>
              <th className="text-center">Camp manual</th>
              <th>Outstanding Items</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((member) => (
              <tr key={member.id} className={member.readinessPercent < 50 ? "bg-error/5" : ""}>
                <td>
                  <div>
                    <p className="font-medium">{member.name}</p>
                    <p className="text-base-content/50 text-xs">{member.email ?? "No email on file"}</p>
                  </div>
                </td>
                <td className="text-center">
                  <ReadinessBadge percent={member.readinessPercent} />
                </td>
                <td className="text-center">
                  <GateStatusDot status={member.gateResults.active.status} />
                </td>
                <td className="text-center">
                  <GateStatusDot status={member.gateResults.profile.status} />
                </td>
                <td className="text-center">
                  <GateStatusDot status={member.gateResults.shift.status} />
                </td>
                <td className="text-center">
                  <GateStatusDot status={member.gateResults.shelter.status} />
                </td>
                <td className="text-center">
                  {member.onboarding.whatsappJoined ? (
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-success" />
                  ) : (
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-base-300" />
                  )}
                </td>
                <td className="text-center">
                  {member.onboarding.meownualAcknowledged ? (
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-success" />
                  ) : (
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-base-300" />
                  )}
                </td>
                <td>
                  {member.outstandingItems.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {member.outstandingItems.map((item) => (
                        <span key={item} className="badge badge-outline badge-sm">
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-success text-xs">All complete</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default async function ReadinessReportPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return <AdminScopeUnavailable scope={scope} action="/admin/reports/readiness" feature="member readiness" />;
  }
  // An event reads that event's participants, dues, waivers and requirements, the same set the
  // reminders use (playa-0i3qp.11.2.62). Annual scope reads the annual rows of its resolved year.
  const members =
    scope.kind === "event"
      ? await fetchEventMemberReadiness(orgId, scope.event.id)
      : await fetchAllMemberReadiness(orgId, scope.year);
  const params = await searchParams;
  const showOutstandingOnly = params.filter === "outstanding";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Member Readiness</h1>
        <p className="text-base-content/60">Track outstanding tasks across all camp members</p>
      </div>

      <SummaryCards members={members} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-base-content/60" />
          <div className="flex gap-1">
            <Button asChild variant={!showOutstandingOnly ? "primary" : "ghost"} size="xs">
              <a href="/admin/reports/readiness">All Members</a>
            </Button>
            <Button asChild variant={showOutstandingOnly ? "primary" : "ghost"} size="xs">
              <a href="/admin/reports/readiness?filter=outstanding">Needs Attention</a>
            </Button>
          </div>
        </div>
        <p className="text-base-content/50 text-sm">
          {showOutstandingOnly
            ? `${members.filter((m) => m.readinessPercent < 100).length} members need attention`
            : `${members.length} members total`}
        </p>
      </div>

      <ReadinessTable members={members} showOutstandingOnly={showOutstandingOnly} />
    </div>
  );
}
