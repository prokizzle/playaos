import { Suspense } from "react";

import { notFound, redirect } from "next/navigation";

import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Card } from "@playaos/ui-kit";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { PageSkeleton } from "@/components/skeletons";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope, type RequestEventScope } from "@/lib/request-event-scope";

import { updateVehiclePassStatus } from "./actions";
import { loadVehiclePassRows } from "./vehicle-pass-rows";
import { VehiclePassStatusSelect } from "./vehicle-pass-status-select";
import {
  VEHICLE_PASS_STATUSES,
  vehiclePassBadgeClass,
  vehiclePassLabel,
  vehiclePassStatusLabels,
} from "./vehicle-pass-statuses";

export default async function AdminVehiclePassesPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) redirect("/admin");
  // Operations delegates (role "member" + adminRoles ["operations"]) passed the gate above.
  const actor = delegatedScopeActor({ orgId, profileId, role }, hasOperations);

  return (
    <Suspense fallback={<PageSkeleton />}>
      <VehiclePassesContent actor={actor} />
    </Suspense>
  );
}

function VehiclePassesHeader({ subtitle }: { subtitle?: string }) {
  return (
    <div>
      <h1 className="font-bold text-3xl">Vehicle Passes</h1>
      <p className="text-base-content/60">{subtitle ?? "Track member vehicle pass status for Burning Man entry"}</p>
    </div>
  );
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({ scope }: { scope: Exclude<RequestEventScope, { kind: "event" | "annual" }> }) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <VehiclePassesHeader />
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action="/admin/vehicle-passes" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <VehiclePassesHeader />
      <Card>
        <p className="text-base-content/60">
          {scope.reason === "undated_event"
            ? "This event has no dates or camp year — set its dates to enable vehicle pass tracking."
            : "No active camp year — set one in Bookkeeping to enable vehicle pass tracking."}
        </p>
      </Card>
    </div>
  );
}

export async function VehiclePassesContent({ actor }: { actor: EventAccessActor }) {
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  const scope = await getRequestEventScope(actor, "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} />;

  const scopeToken = eventScopeToken(scope);
  const isEvent = scope.kind === "event";
  const { members, gapCount, capacity } = await loadVehiclePassRows(actor.orgId, scope);

  const stats = {
    total: members.length,
    havePass: members.filter((m) => m.vehicle_pass_status === "have_pass").length,
    needPass: members.filter((m) => m.vehicle_pass_status === "need_pass").length,
    notSet: members.filter((m) => m.vehicle_pass_status === null).length,
  };

  return (
    <div className="space-y-6">
      <VehiclePassesHeader subtitle={isEvent ? `Vehicle pass status for ${scope.event.name}` : undefined} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.total}</div>
            <div className="text-base-content/60 text-sm">Total Members</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">{stats.havePass}</div>
            <div className="text-base-content/60 text-sm">Have Pass</div>
          </div>
        </div>
        <div className="card border border-error/30 bg-error/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-error">{stats.needPass}</div>
            <div className="text-base-content/60 text-sm">Need Pass</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">{stats.notSet}</div>
            <div className="text-base-content/60 text-sm">Not Set</div>
          </div>
        </div>
      </div>

      {capacity && (
        <Card>
          <p>
            <strong>{capacity.assignedCount}</strong> of {capacity.totalAllocated} allocated passes assigned ·{" "}
            <strong>{capacity.remaining}</strong> remaining
          </p>
        </Card>
      )}

      {gapCount > 0 && (
        <div className="alert alert-warning">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 stroke-current"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
          <span>
            <strong>
              {gapCount} member{gapCount !== 1 ? "s" : ""}
            </strong>{" "}
            still need vehicle passes!
          </span>
        </div>
      )}

      <Card noPadding>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              {isEvent && <th>Participation</th>}
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!members || members.length === 0 ? (
              <tr>
                <td colSpan={isEvent ? 5 : 4} className="py-8 text-center text-base-content/60">
                  No members found
                </td>
              </tr>
            ) : (
              members.map((member) => (
                <tr key={member.id}>
                  <td className="font-medium">{member.name}</td>
                  <td>{member.email || "No email on file"}</td>
                  {member.participation && (
                    <td className="text-sm">
                      <span className="badge badge-ghost">{member.participation.status}</span>
                      <span className="ml-1 text-base-content/60">
                        {member.participation.attendance ?? "no response"}
                      </span>
                    </td>
                  )}
                  <td>
                    <span className={`badge ${vehiclePassBadgeClass(member.vehicle_pass_status)}`}>
                      {vehiclePassLabel(member.vehicle_pass_status)}
                    </span>
                  </td>
                  <td>
                    {/* Keyed by scope: switching events remounts the editor, so a draft typed for one
                        event can never be submitted with the next event's token. */}
                    <VehiclePassStatusSelect
                      key={scopeToken}
                      userId={member.id}
                      currentStatus={member.vehicle_pass_status}
                      statuses={VEHICLE_PASS_STATUSES}
                      statusLabels={vehiclePassStatusLabels}
                      scope={scopeToken}
                      updateAction={updateVehiclePassStatus}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <p className="text-base-content/60 text-sm">Total: {members.length} members</p>
    </div>
  );
}
