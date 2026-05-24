import { db } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, eq, isNull, or, sql } from "drizzle-orm";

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
  // V2: admin gate before any DB write.
  const { orgId } = await requireAdminContext();

  // V3: year derived from the camp's active year, not the server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) return; // Page short-circuits to no-active-year UI in this case.

  // Validate FormData fields — the previous version blind-cast both userId
  // (allowing empty strings to reach upsertCampYear) and status (allowing
  // arbitrary unknown values into the ticketStatus column).
  const userId = formData.get("userId");
  const rawStatus = formData.get("status");
  const confirmationNumber = formData.get("confirmationNumber");

  if (typeof userId !== "string" || userId.length === 0) return;

  let status: TicketStatus | null = null;
  if (typeof rawStatus === "string" && rawStatus.length > 0) {
    if (!(TICKET_STATUSES as readonly string[]).includes(rawStatus)) return;
    status = rawStatus as TicketStatus;
  }

  const confirmation =
    typeof confirmationNumber === "string" && confirmationNumber.length > 0 ? confirmationNumber : null;

  try {
    await upsertCampYear(userId, activeYear.year, orgId, {
      ticketStatus: status,
      ticketConfirmationNumber: confirmation,
    });
  } catch (error) {
    logError(error, { action: "updateTicketStatus" });
  }

  invalidate.adminTickets();
}

export default async function AdminTicketsPage(props: { searchParams: Promise<{ status?: string; search?: string }> }) {
  const searchParams = await props.searchParams;
  // V2: admin gate.
  const { orgId } = await requireAdminContext();

  // V3: active year. Render an explicit empty state when no year is active
  // so the page still renders rather than 500ing on a missing currentYear.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-3xl">Ticket Tracking</h1>
          <p className="text-base-content/60">Track member ticket status for Burning Man entry</p>
        </div>
        <SectionCard>
          <p className="text-base-content/60">
            No active camp year — set one in Bookkeeping to enable ticket tracking.
          </p>
        </SectionCard>
      </div>
    );
  }
  const currentYear = activeYear.year;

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
    // V1: scope the JOIN by orgId so the profile row also has to belong to
    // the current org (the WHERE clause already filters memberCampYears,
    // but joining unconstrained would cross-leak profiles in the unlikely
    // case of a userId collision across orgs).
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(...whereConditions));

  let rows = rowsRaw.filter((r) => r.profileId !== null);

  if (searchParams.search) {
    const search = searchParams.search.toLowerCase();
    rows = rows.filter(
      (r) => r.profileName?.toLowerCase().includes(search) || r.profileEmail?.toLowerCase().includes(search),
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

  const gapCountResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(memberCampYears)
    // V1: join profiles so the count matches the table below (which also
    // requires the profile to exist in this org). Orphan memberCampYears
    // rows would otherwise inflate the gap count.
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
        or(eq(memberCampYears.ticketStatus, "need_ticket"), isNull(memberCampYears.ticketStatus)),
      ),
    );
  const gapCount = Number(gapCountResult[0]?.count ?? 0);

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
          <span>
            <strong>
              {gapCount} member{gapCount !== 1 ? "s" : ""}
            </strong>{" "}
            still need tickets!
          </span>
        </div>
      )}

      <SectionCard title="Filters">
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
          <button type="submit" className="btn btn-primary">
            Filter
          </button>
          <a href="/admin/tickets" className="btn btn-outline">
            Clear
          </a>
        </form>
      </SectionCard>

      <SectionCard noPadding>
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
                      year={currentYear}
                      updateAction={updateTicketStatus}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </SectionCard>

      <p className="text-base-content/60 text-sm">Total: {members.length} members</p>
    </div>
  );
}
