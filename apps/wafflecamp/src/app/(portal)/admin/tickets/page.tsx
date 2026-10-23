import { redirect } from "next/navigation";

import { Car } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { updateTicketStatus, updateVehiclePassStatus } from "./actions";
import { TicketStatusSelect } from "./ticket-status-select";
import { TICKET_STATUSES, type TicketStatus } from "./ticket-statuses";
import { VehiclePassSelect } from "./vehicle-pass-select";
import { VEHICLE_PASS_STATUSES, type VehiclePassStatus } from "./vehicle-pass-statuses";

const ticketStatusLabels: Record<TicketStatus, string> = {
  have_ticket: "Have Ticket",
  need_ticket: "Need Ticket",
  step_enrolled: "STEP Enrolled",
  low_income_approved: "Low Income Approved",
};

const ticketStatusColors: Record<TicketStatus, string> = {
  have_ticket: "badge-success",
  need_ticket: "badge-error",
  step_enrolled: "badge-warning",
  low_income_approved: "badge-info",
};

const vehiclePassLabels: Record<VehiclePassStatus, string> = {
  have_pass: "Have Pass",
  need_pass: "Need Pass",
  not_needed: "Not Needed",
};

function ticketBadgeClass(status: string | null): string {
  return status ? (ticketStatusColors[status as TicketStatus] ?? "badge-ghost") : "badge-ghost";
}

function ticketLabel(status: string | null): string {
  return status ? (ticketStatusLabels[status as TicketStatus] ?? status) : "Not Set";
}

const vehiclePassColors: Record<VehiclePassStatus, string> = {
  have_pass: "badge-success",
  need_pass: "badge-error",
  not_needed: "badge-ghost",
};

function vehiclePassBadgeClass(status: string | null): string {
  return status ? (vehiclePassColors[status as VehiclePassStatus] ?? "badge-ghost") : "badge-ghost";
}

function vehiclePassLabel(status: string | null): string {
  return status ? (vehiclePassLabels[status as VehiclePassStatus] ?? status) : "Not Set";
}

export default async function AdminTicketsPage(props: { searchParams: Promise<{ status?: string; search?: string }> }) {
  const searchParams = await props.searchParams;
  const currentYear = new Date().getFullYear();
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }
  // Writes remain on Supabase until the authenticated ticket/pass actions move too.
  const allRows = await getPlayaos(memberToken).tickets.getAdminPageData(currentYear);

  // Apply filters for the table display
  let filteredRows = allRows ?? [];

  if (searchParams.status && searchParams.status !== "all") {
    if (searchParams.status === "not_set") {
      filteredRows = filteredRows.filter((r) => r.ticket_status === null);
    } else if (searchParams.status === "need_pass") {
      filteredRows = filteredRows.filter((r) => r.vehicle_pass_status === "need_pass");
    } else {
      filteredRows = filteredRows.filter((r) => r.ticket_status === searchParams.status);
    }
  }

  if (searchParams.search) {
    const search = searchParams.search.toLowerCase();
    filteredRows = filteredRows.filter(
      (r) => r.name?.toLowerCase().includes(search) || r.email?.toLowerCase().includes(search),
    );
  }

  const members = [...filteredRows].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  // Stats from ALL members (unfiltered) so they don't change when filters are applied
  const allMembers = allRows.map((r) => ({
    ticket_status: r.ticket_status,
    vehicle_pass_status: r.vehicle_pass_status,
  }));

  const needTicketCount = allMembers.filter((m) => m.ticket_status === "need_ticket").length;
  const needPassCount = allMembers.filter((m) => m.vehicle_pass_status === "need_pass").length;

  const stats = {
    total: allMembers.length,
    haveTicket: allMembers.filter((m) => m.ticket_status === "have_ticket").length,
    needTicket: needTicketCount,
    step: allMembers.filter((m) => m.ticket_status === "step_enrolled").length,
    lowIncome: allMembers.filter((m) => m.ticket_status === "low_income_approved").length,
    ticketNotSet: allMembers.filter((m) => m.ticket_status === null).length,
    havePass: allMembers.filter((m) => m.vehicle_pass_status === "have_pass").length,
    needPass: needPassCount,
    passNotNeeded: allMembers.filter((m) => m.vehicle_pass_status === "not_needed").length,
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Ticket & Vehicle Pass Tracking" subtitle="Track member ticket and vehicle pass status" />

      {/* Ticket Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.total}</div>
            <div className="text-base-content/60 text-sm">Total Attending</div>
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
        <div className="card border bg-base-200">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">{stats.ticketNotSet}</div>
            <div className="text-base-content/60 text-sm">Not Set</div>
          </div>
        </div>
      </div>

      {/* Vehicle Pass Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="flex items-center gap-2">
              <Car className="h-4 w-4 text-success" />
              <div className="font-bold text-2xl text-success">{stats.havePass}</div>
            </div>
            <div className="text-base-content/60 text-sm">Have Vehicle Pass</div>
          </div>
        </div>
        <div className="card border border-error/30 bg-error/10">
          <div className="card-body p-4">
            <div className="flex items-center gap-2">
              <Car className="h-4 w-4 text-error" />
              <div className="font-bold text-2xl text-error">{stats.needPass}</div>
            </div>
            <div className="text-base-content/60 text-sm">Need Vehicle Pass</div>
          </div>
        </div>
        <div className="card border bg-base-200">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">{stats.passNotNeeded}</div>
            <div className="text-base-content/60 text-sm">Not Needed</div>
          </div>
        </div>
        <div className="card border bg-base-200">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">
              {stats.total - stats.havePass - stats.needPass - stats.passNotNeeded}
            </div>
            <div className="text-base-content/60 text-sm">Not Set</div>
          </div>
        </div>
      </div>

      {/* Alerts */}
      {needTicketCount > 0 && (
        <div className="alert alert-warning">
          <span>
            <strong>
              {needTicketCount} member{needTicketCount !== 1 ? "s" : ""}
            </strong>{" "}
            need tickets!
          </span>
        </div>
      )}
      {needPassCount > 0 && (
        <div className="alert alert-info">
          <span>
            <strong>
              {needPassCount} member{needPassCount !== 1 ? "s" : ""}
            </strong>{" "}
            need vehicle passes!
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-lg">Filters</h2>
        </div>
        <div className="card-body">
          <form className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end">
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
                className="input input-bordered w-full bg-base-200 sm:w-48"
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
                className="select select-bordered w-full bg-base-200 sm:w-44"
              >
                <option value="all">All Statuses</option>
                <option value="not_set">Ticket Not Set</option>
                {TICKET_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {ticketStatusLabels[status]}
                  </option>
                ))}
                <option value="need_pass">Need Vehicle Pass</option>
              </select>
            </fieldset>
            <button type="submit" className="btn btn-primary">
              Filter
            </button>
            <a href="/admin/tickets" className="btn btn-outline">
              Clear
            </a>
          </form>
        </div>
      </div>

      {/* Members Table */}
      <div className="card overflow-x-auto bg-base-100 shadow">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="hidden sm:table-cell">Email</th>
              <th>Ticket</th>
              <th className="hidden md:table-cell">Ticket #</th>
              <th>Vehicle Pass</th>
              <th className="hidden lg:table-cell">Pass #</th>
            </tr>
          </thead>
          <tbody>
            {!members || members.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-base-content/60">
                  No members found
                </td>
              </tr>
            ) : (
              members.map((member) => (
                <tr key={member.id}>
                  <td className="font-medium">
                    <div>{member.name}</div>
                    <div className="text-base-content/50 text-xs sm:hidden">{member.email}</div>
                  </td>
                  <td className="hidden sm:table-cell">{member.email}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className={`badge ${ticketBadgeClass(member.ticket_status)}`}>
                        {ticketLabel(member.ticket_status)}
                      </span>
                      <TicketStatusSelect
                        userId={member.id}
                        currentStatus={member.ticket_status ?? ""}
                        currentConfirmation={member.ticket_confirmation_number}
                        statuses={TICKET_STATUSES}
                        statusLabels={ticketStatusLabels}
                        updateAction={updateTicketStatus}
                      />
                    </div>
                  </td>
                  <td className="hidden text-base-content/60 text-sm md:table-cell">
                    {member.ticket_confirmation_number || "-"}
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className={`badge ${vehiclePassBadgeClass(member.vehicle_pass_status)}`}>
                        {vehiclePassLabel(member.vehicle_pass_status)}
                      </span>
                      <VehiclePassSelect
                        userId={member.id}
                        currentStatus={member.vehicle_pass_status ?? ""}
                        currentConfirmation={member.vehicle_pass_confirmation}
                        statuses={VEHICLE_PASS_STATUSES}
                        statusLabels={vehiclePassLabels}
                        updateAction={updateVehiclePassStatus}
                      />
                    </div>
                  </td>
                  <td className="hidden text-base-content/60 text-sm lg:table-cell">
                    {member.vehicle_pass_confirmation || "-"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="text-base-content/60 text-sm">Total: {members?.length ?? 0} members</p>
    </div>
  );
}
