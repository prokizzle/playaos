import { and, eq, isNull, or, sql } from "drizzle-orm";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";

import { TicketStatusSelect } from "./ticket-status-select";

const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;

type TicketStatus = (typeof TICKET_STATUSES)[number];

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

function ticketBadgeClass(status: string | null): string {
  return status ? (ticketStatusColors[status as TicketStatus] ?? "badge-ghost") : "badge-ghost";
}

function ticketLabel(status: string | null): string {
  return status ? (ticketStatusLabels[status as TicketStatus] ?? status) : "Not Set";
}

async function updateTicketStatus(formData: FormData) {
  "use server";
  const userId = formData.get("userId") as string;
  const status = formData.get("status") as TicketStatus;
  const confirmationNumber = formData.get("confirmationNumber") as string;
  const currentYear = new Date().getFullYear();

  const { requireOrgContext } = await import("@/lib/auth/clerk");
  const { orgId } = await requireOrgContext();

  try {
    await upsertCampYear(userId, currentYear, orgId, {
      ticketStatus: status,
      ticketConfirmationNumber: confirmationNumber || null,
    });
  } catch (error) {
    logError(error, { action: "updateTicketStatus" });
  }

  invalidate.adminTickets();
}

export default async function AdminTicketsPage(props: { searchParams: Promise<{ status?: string; search?: string }> }) {
  const searchParams = await props.searchParams;
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Get all attending members with ticket info
  const whereConditions = [eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)];

  if (searchParams.status && searchParams.status !== "all") {
    if (searchParams.status === "not_set") {
      whereConditions.push(isNull(memberCampYears.ticketStatus));
    } else {
      whereConditions.push(eq(memberCampYears.ticketStatus, searchParams.status as TicketStatus));
    }
  }

  const rowsRaw = await db
    .select({
      ticketStatus: memberCampYears.ticketStatus,
      ticketConfirmationNumber: memberCampYears.ticketConfirmationNumber,
      profileId: profiles.id,
      profileName: profiles.name,
      profileEmail: profiles.email,
      profileStatus: profiles.status,
      profileRole: profiles.role,
    })
    .from(memberCampYears)
    .innerJoin(profiles, eq(memberCampYears.userId, profiles.id))
    .where(and(...whereConditions));

  let rows = rowsRaw.filter((r) => r.profileId !== null);

  // Apply search filter in app code
  if (searchParams.search) {
    const search = searchParams.search.toLowerCase();
    rows = rows.filter(
      (r) =>
        r.profileName?.toLowerCase().includes(search) ||
        r.profileEmail?.toLowerCase().includes(search),
    );
  }

  const members = rows
    .map((r) => ({
      id: r.profileId ?? "",
      name: r.profileName ?? "",
      email: r.profileEmail ?? "",
      ticket_status: r.ticketStatus,
      ticket_confirmation_number: r.ticketConfirmationNumber,
    }))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  // Get ticket gap count (need_ticket or not yet set) among attending members
  const gapCountResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
        or(eq(memberCampYears.ticketStatus, "need_ticket"), isNull(memberCampYears.ticketStatus)),
      ),
    );
  const gapCount = Number(gapCountResult[0]?.count ?? 0);

  // Stats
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
        <p className="text-base-content/60">Track member ticket status for Burning Man entry</p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <div className="card border bg-base-100">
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
        <div className="card border bg-base-200">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-base-content/60">{stats.notSet}</div>
            <div className="text-base-content/60 text-sm">Not Set</div>
          </div>
        </div>
      </div>

      {/* Gap Alert */}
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
            still need tickets!
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-lg">Filters</h2>
        </div>
        <div className="p-6">
          <form className="flex flex-wrap gap-4">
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
                className="input input-bordered w-48"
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
                className="select select-bordered w-44"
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
      <div className="overflow-hidden rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Status</th>
              <th>Confirmation #</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!members || members.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-base-content/60">
                  No members found
                </td>
              </tr>
            ) : (
              members.map((member) => (
                <tr key={member.id}>
                  <td className="font-medium">{member.name}</td>
                  <td>{member.email}</td>
                  <td>
                    <span className={`badge ${ticketBadgeClass(member.ticket_status)}`}>
                      {ticketLabel(member.ticket_status)}
                    </span>
                  </td>
                  <td className="text-base-content/60 text-sm">{member.ticket_confirmation_number || "-"}</td>
                  <td>
                    <TicketStatusSelect
                      userId={member.id}
                      currentStatus={member.ticket_status ?? ""}
                      currentConfirmation={member.ticket_confirmation_number}
                      statuses={TICKET_STATUSES}
                      statusLabels={ticketStatusLabels}
                      updateAction={updateTicketStatus}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="text-base-content/60 text-sm">Total: {members.length} members</p>
    </div>
  );
}
