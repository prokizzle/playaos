import { Suspense } from "react";

import { notFound, redirect } from "next/navigation";

import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button, Card } from "@playaos/ui-kit";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { PageSkeleton } from "@/components/skeletons";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope, type RequestEventScope } from "@/lib/request-event-scope";

import { updateTicketStatus } from "./actions";
import { loadTicketRows } from "./ticket-rows";
import { TicketStatusSelect } from "./ticket-status-select";
import { TICKET_STATUSES, ticketBadgeClass, ticketLabel, ticketStatusLabels } from "./ticket-statuses";

export default async function AdminTicketsPage(props: { searchParams: Promise<{ status?: string; search?: string }> }) {
  const searchParams = await props.searchParams;
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) redirect("/admin");
  // Operations delegates (role "member" + adminRoles ["operations"]) passed the gate above.
  const actor = delegatedScopeActor({ orgId, profileId, role }, hasOperations);
  // The guard checks the same scope the content reads: the selected event, the year's single
  // event, or the annual path (org features). Unrenderable scopes keep the org-level check and
  // render their own notice or 404.
  const scope = await getRequestEventScope(actor, "manage");
  await requireEventFeatureInScope("ShelterManagement", orgId, scope.kind === "event" ? scope.event.id : null);

  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketsContent actor={actor} searchParams={searchParams} scope={scope} />
    </Suspense>
  );
}

function TicketsHeader({ subtitle }: { subtitle?: string }) {
  return (
    <div>
      <h1 className="font-bold text-3xl">Ticket Tracking</h1>
      <p className="text-base-content/60">{subtitle ?? "Track member ticket status for Burning Man entry"}</p>
    </div>
  );
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({ scope }: { scope: Exclude<RequestEventScope, { kind: "event" | "annual" }> }) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <TicketsHeader />
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action="/admin/tickets" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <TicketsHeader />
      <Card>
        <p className="text-base-content/60">
          {scope.reason === "undated_event"
            ? "This event has no dates or camp year — set its dates to enable ticket tracking."
            : "No active camp year — set one in Bookkeeping to enable ticket tracking."}
        </p>
      </Card>
    </div>
  );
}

export async function TicketsContent({
  actor,
  searchParams,
  scope: resolvedScope,
}: {
  actor: EventAccessActor;
  searchParams: { status?: string; search?: string };
  /** The scope the page already resolved for its guard; resolved here when absent. */
  scope?: RequestEventScope;
}) {
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  const scope = resolvedScope ?? (await getRequestEventScope(actor, "manage"));
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} />;

  const currentYear = scope.year;
  const scopeToken = eventScopeToken(scope);
  const isEvent = scope.kind === "event";
  const { members, gapCount } = await loadTicketRows(actor.orgId, scope, searchParams);

  const stats = {
    total: members.length,
    haveTicket: members.filter((m) => m.ticket_status === "have_ticket").length,
    needTicket: members.filter((m) => m.ticket_status === "need_ticket").length,
    step: members.filter((m) => m.ticket_status === "step_enrolled").length,
    lowIncome: members.filter((m) => m.ticket_status === "low_income_approved").length,
    notSet: members.filter((m) => m.ticket_status === null).length,
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Ticket Tracking</h1>
        <p className="text-base-content/60">
          {isEvent ? `Ticket status for ${scope.event.name}` : "Track member ticket status for Burning Man entry"}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.total}</div>
            <div className="text-base-content/60 text-sm">Total Members</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">{stats.haveTicket}</div>
            <div className="text-base-content/60 text-sm">Have Ticket</div>
          </div>
        </div>
        <div className="card border border-error/30 bg-error/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-error">{stats.needTicket}</div>
            <div className="text-base-content/60 text-sm">Need Ticket</div>
          </div>
        </div>
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-warning">{stats.step}</div>
            <div className="text-base-content/60 text-sm">STEP Enrolled</div>
          </div>
        </div>
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-info">{stats.lowIncome}</div>
            <div className="text-base-content/60 text-sm">Low Income</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">{stats.notSet}</div>
            <div className="text-base-content/60 text-sm">Not Set</div>
          </div>
        </div>
      </div>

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
          {isEvent ? (
            <span>
              <strong>{`${gapCount} confirmed attendee${gapCount !== 1 ? "s" : ""} without tickets`}</strong>
            </span>
          ) : (
            <span>
              <strong>
                {gapCount} member{gapCount !== 1 ? "s" : ""}
              </strong>{" "}
              still need tickets!
            </span>
          )}
        </div>
      )}

      <Card title="Filters">
        <form className="flex flex-wrap gap-4">
          {isEvent && <input type="hidden" name="eventId" value={scope.event.id} />}
          <fieldset className="fieldset">
            <label className="fieldset-legend sr-only" htmlFor="search">
              Search
            </label>
            <input
              id="search"
              name="search"
              type="text"
              placeholder="Search name or email..."
              defaultValue={searchParams.search}
              className="input input-bordered w-48 bg-base-200"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend sr-only" htmlFor="filter-ticket-status">
              Status
            </label>
            <select
              id="filter-ticket-status"
              name="status"
              defaultValue={searchParams.status || "all"}
              className="select select-bordered w-44 bg-base-200"
            >
              <option value="all">All Statuses</option>
              <option value="not_set">Not Set</option>
              {TICKET_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {ticketStatusLabels[status]}
                </option>
              ))}
            </select>
          </fieldset>
          <Button variant="primary" type="submit">
            Filter
          </Button>
          <Button asChild variant="outline">
            <a href={isEvent ? `/admin/tickets?eventId=${scope.event.id}` : "/admin/tickets"}>Clear</a>
          </Button>
        </form>
      </Card>

      <Card noPadding>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="hidden sm:table-cell">Email</th>
              {isEvent && <th>Participation</th>}
              <th>Status</th>
              <th className="hidden md:table-cell">Confirmation #</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!members || members.length === 0 ? (
              <tr>
                <td colSpan={isEvent ? 6 : 5} className="py-8 text-center text-base-content/60">
                  No members found
                </td>
              </tr>
            ) : (
              members.map((member) => (
                <tr key={member.id}>
                  <td className="font-medium">{member.name}</td>
                  <td className="hidden sm:table-cell">{member.email || "No email on file"}</td>
                  {member.participation && (
                    <td className="text-sm">
                      <span className="badge badge-ghost">{member.participation.status}</span>
                      <span className="ml-1 text-base-content/60">
                        {member.participation.attendance ?? "no response"}
                      </span>
                    </td>
                  )}
                  <td>
                    <span className={`badge ${ticketBadgeClass(member.ticket_status)}`}>
                      {ticketLabel(member.ticket_status)}
                    </span>
                  </td>
                  <td className="hidden text-base-content/60 text-sm md:table-cell">
                    {member.ticket_confirmation_number || "-"}
                  </td>
                  <td>
                    {/* Keyed by scope: switching events remounts the editor, so a draft typed for one
                        event can never be submitted with the next event's token. */}
                    <TicketStatusSelect
                      key={scopeToken}
                      userId={member.id}
                      currentStatus={member.ticket_status ?? ""}
                      currentConfirmation={member.ticket_confirmation_number}
                      statuses={TICKET_STATUSES}
                      statusLabels={ticketStatusLabels}
                      year={currentYear}
                      scope={scopeToken}
                      updateAction={updateTicketStatus}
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
