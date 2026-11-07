import { dbAdmin } from "@playa-os/db/client";
import { profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { getSapRoster } from "@playa-os/portal-data/queries/sap";
import { Badge, Button, Card } from "@playaos/ui-kit";
import { and, asc, eq, isNull, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { getOperationsPageScope, OPERATIONS_ROLE_REQUIRED } from "@/lib/operations-event-scope";
import { eventScopeToken } from "@/lib/request-event-scope";

import {
  addDayAllocation,
  createAssignment,
  deleteAssignment,
  deleteDayAllocation,
  updateAllocation,
  updateAssignment,
  updateDayAllocation,
} from "./actions";
import { SapArrivalGrid, type SapGridMember } from "./sap-arrival-grid";
import { SapAssignmentForm } from "./sap-assignment-form";
import { SapAssignmentsTable } from "./sap-assignments-table";
import { SapDayAllocations } from "./sap-day-allocations";

const TITLE = "Early Arrival Passes";

/** The scope's rows: the event's, or the year's annual (`event_id IS NULL`) rows. */
function inScope(
  table: typeof sapAllocations | typeof sapAssignments | typeof sapDayAllocations,
  scope: { year: number; eventId?: string },
): SQL {
  return scope.eventId
    ? eq(table.eventId, scope.eventId)
    : (and(isNull(table.eventId), eq(table.year, scope.year)) as SQL);
}

export default async function AdminSapPage() {
  const page = await getOperationsPageScope();
  if (!page) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">{TITLE}</h1>
        <Card>
          <p className="text-base-content/60">{OPERATIONS_ROLE_REQUIRED} to manage SAPs.</p>
        </Card>
      </div>
    );
  }
  const { orgId, scope: requestScope } = page;
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  await requireEventFeatureInScope(
    "ShelterManagement",
    orgId,
    requestScope.kind === "event" ? requestScope.event.id : null,
  );
  if (requestScope.kind !== "event" && requestScope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">{TITLE}</h1>
        <AdminScopeUnavailable scope={requestScope} action="/admin/sap" feature="SAPs" />
      </div>
    );
  }
  const currentYear = requestScope.year;
  const scope =
    requestScope.kind === "event" ? { year: currentYear, eventId: requestScope.event.id } : { year: currentYear };
  const label = requestScope.kind === "event" ? requestScope.event.name : String(currentYear);
  // An archived event is shown read-only: no mutation is rendered, and every write action refuses.
  // ADR-132: an archived event loads read-only; every action re-resolves with write access and is
  // refused centrally, so this flag only hides controls.
  const readOnly = requestScope.kind === "event" && requestScope.event.status === "archived";
  const token = eventScopeToken(requestScope);

  const allocation = await dbAdmin.query.sapAllocations.findFirst({
    where: and(inScope(sapAllocations, scope), eq(sapAllocations.orgId, orgId)),
  });

  const rawDayAllocations = await dbAdmin
    .select({
      id: sapDayAllocations.id,
      accessDate: sapDayAllocations.accessDate,
      slotsAvailable: sapDayAllocations.slotsAvailable,
      notes: sapDayAllocations.notes,
    })
    .from(sapDayAllocations)
    .where(and(inScope(sapDayAllocations, scope), eq(sapDayAllocations.orgId, orgId)))
    .orderBy(asc(sapDayAllocations.accessDate));

  const dayAllocations = rawDayAllocations.map((da) => ({
    id: da.id,
    year: currentYear,
    access_date: da.accessDate,
    slots_available: da.slotsAvailable,
    notes: da.notes,
  }));

  // V1: scope sap_profiles JOIN to orgId so a cross-tenant userId on
  // sapAssignments cannot leak member name/email.
  const sapProfileAlias = alias(profiles, "sap_profiles");
  const rawAssignments = await dbAdmin
    .select({
      id: sapAssignments.id,
      userId: sapAssignments.userId,
      vehicleDescription: sapAssignments.vehicleDescription,
      licensePlate: sapAssignments.licensePlate,
      arrivalDate: sapAssignments.arrivalDate,
      notes: sapAssignments.notes,
      sapNumber: sapAssignments.sapNumber,
      profileId: sapProfileAlias.id,
      profileName: sapProfileAlias.name,
      profileEmail: sapProfileAlias.email,
    })
    .from(sapAssignments)
    .leftJoin(sapProfileAlias, and(eq(sapAssignments.userId, sapProfileAlias.id), eq(sapProfileAlias.orgId, orgId)))
    .where(and(inScope(sapAssignments, scope), eq(sapAssignments.orgId, orgId)))
    .orderBy(asc(sapAssignments.createdAt));

  // The scope's roster: an event's participants with their event build arrival, or every member
  // with the year's annual arrival.
  const roster = await getSapRoster(orgId, scope);
  const buildArrivalMap = new Map(roster.map((member) => [member.id, member.buildArrivalDate ?? null]));

  const assignments = rawAssignments.map((a) => ({
    id: a.id,
    user_id: a.userId,
    year: currentYear,
    vehicle_description: a.vehicleDescription,
    license_plate: a.licensePlate,
    arrival_date: a.arrivalDate,
    notes: a.notes,
    sap_number: a.sapNumber,
    profile: a.profileId
      ? {
          id: a.profileId,
          name: a.profileName,
          email: a.profileEmail ?? "",
          build_arrival_date: buildArrivalMap.get(a.profileId) ?? null,
        }
      : null,
  }));

  const assignedPerDay = new Map<string, number>();
  for (const a of assignments) {
    if (a.arrival_date) {
      assignedPerDay.set(a.arrival_date, (assignedPerDay.get(a.arrival_date) ?? 0) + 1);
    }
  }

  const dayAllocationData = dayAllocations.map((da) => ({
    id: da.id,
    accessDate: da.access_date,
    slotsAvailable: da.slots_available,
    assignedCount: assignedPerDay.get(da.access_date) ?? 0,
    remaining: da.slots_available - (assignedPerDay.get(da.access_date) ?? 0),
    notes: da.notes,
  }));

  const hasDayAllocations = dayAllocations.length > 0;
  const totalFromDays = dayAllocations.reduce((sum, da) => sum + da.slots_available, 0);
  const totalAllocated = hasDayAllocations ? totalFromDays : (allocation?.totalAllocated ?? 0);
  const assignedCount = assignments.length;
  const remaining = totalAllocated - assignedCount;

  const availableDays = dayAllocationData
    .filter((da) => da.remaining > 0)
    .map((da) => ({ date: da.accessDate, remaining: da.remaining }));

  const assignedUserIds = new Set(assignments.map((a) => a.user_id));
  const unassignedMembers = roster
    .filter((m) => m.status === "active" || m.role === "member" || m.role === "admin")
    .filter((m) => !assignedUserIds.has(m.id))
    .map((m) => ({ id: m.id, name: m.name ?? "Unknown", email: m.email }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const buildWeekMembers = roster
    .filter((m) => m.status === "active" && m.buildArrivalDate)
    .map((m) => ({ id: m.id, name: m.name, email: m.email, build_arrival_date: m.buildArrivalDate ?? null }))
    .sort(
      (a, b) =>
        (a.build_arrival_date ?? "").localeCompare(b.build_arrival_date ?? "") ||
        (a.name ?? "").localeCompare(b.name ?? ""),
    );

  const sapAssignmentMap = new Map(assignments.map((a) => [a.profile?.id ?? a.user_id, a]));

  const gridMembersMap = new Map<string, SapGridMember>();

  for (const m of buildWeekMembers) {
    const sap = sapAssignmentMap.get(m.id);
    gridMembersMap.set(m.id, {
      id: m.id,
      name: m.name ?? "Unknown",
      email: m.email,
      buildArrivalDate: m.build_arrival_date,
      sapStatus: sap ? "allocated" : "needs",
      sapArrivalDate: sap?.arrival_date ?? null,
      vehicleDescription: sap?.vehicle_description ?? null,
    });
  }

  for (const a of assignments) {
    const id = a.profile?.id ?? a.user_id;
    if (!gridMembersMap.has(id)) {
      gridMembersMap.set(id, {
        id,
        name: a.profile?.name ?? "Unknown",
        email: a.profile?.email ?? "",
        buildArrivalDate: null,
        sapStatus: "allocated",
        sapArrivalDate: a.arrival_date,
        vehicleDescription: a.vehicle_description,
      });
    }
  }

  const gridMembers = Array.from(gridMembersMap.values()).sort((a, b) => {
    const dateA = a.sapArrivalDate || a.buildArrivalDate || "9999";
    const dateB = b.sapArrivalDate || b.buildArrivalDate || "9999";
    return dateA.localeCompare(dateB) || a.name.localeCompare(b.name);
  });

  const allDates = gridMembers.map((m) => m.sapArrivalDate || m.buildArrivalDate).filter((d): d is string => d != null);
  const gridDates: string[] = [];
  if (allDates.length > 0) {
    const minDate = new Date(`${allDates[0]}T12:00:00`);
    const maxArrival = new Date(`${allDates[allDates.length - 1]}T12:00:00`);
    const endDate = new Date(maxArrival);
    endDate.setDate(endDate.getDate() + 3);
    for (let d = new Date(minDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      gridDates.push(d.toISOString().split("T")[0]);
    }
  }

  const tableAssignments = assignments.map((a) => ({
    id: a.id,
    userId: a.user_id,
    sapNumber: a.sap_number ?? null,
    memberName: a.profile?.name ?? "Unknown",
    memberEmail: a.profile?.email ?? "",
    vehicleDescription: a.vehicle_description,
    licensePlate: a.license_plate,
    arrivalDate: a.arrival_date,
    memberArrivalDate: a.profile?.build_arrival_date ?? null,
    notes: a.notes,
  }));

  const canAssign = !readOnly && remaining > 0 && unassignedMembers.length > 0;

  // Keyed by scope: switching events remounts every form, so no draft from event A survives into B.
  return (
    <div key={token} className="space-y-6">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="font-bold text-3xl">{TITLE}</h1>
          {readOnly && <Badge tone="neutral">Archived · read-only</Badge>}
        </div>
        <p className="text-base-content/60">Manage Staff Access Passes (SAPs) for build week {label}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{totalAllocated}</div>
            <div className="text-base-content/60 text-sm">Total Allocated</div>
          </div>
        </div>
        <div className="card border border-primary/30 bg-primary/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-primary">{assignedCount}</div>
            <div className="text-base-content/60 text-sm">Assigned</div>
          </div>
        </div>
        <div
          className={`card border ${remaining > 0 ? "border-success/30 bg-success/10" : "border-error/30 bg-error/10"}`}
        >
          <div className="card-body p-4">
            <div className={`font-bold text-2xl ${remaining > 0 ? "text-success" : "text-error"}`}>{remaining}</div>
            <div className="text-base-content/60 text-sm">Remaining</div>
          </div>
        </div>
      </div>

      {!readOnly && (
        <SapDayAllocations
          dayAllocations={dayAllocationData}
          year={currentYear}
          addAction={addDayAllocation.bind(null, token)}
          updateAction={updateDayAllocation.bind(null, token)}
          deleteAction={deleteDayAllocation.bind(null, token)}
        />
      )}

      {!readOnly && !hasDayAllocations && (
        <Card title="Overall Allocation">
          <p className="mb-4 text-base-content/60 text-sm">
            Set a total SAP count, or use the day-level distribution above for per-day control.
          </p>
          <form
            action={async (fd: FormData) => {
              "use server";
              await updateAllocation(token, fd);
            }}
            className="flex flex-wrap items-end gap-4"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="sap-total-allocated">
                Total SAPs Allocated
              </label>
              <input
                id="sap-total-allocated"
                type="number"
                name="totalAllocated"
                defaultValue={allocation?.totalAllocated ?? 0}
                min="0"
                className="input input-bordered w-24 bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset flex-1">
              <label className="fieldset-legend" htmlFor="sap-notes">
                Notes
              </label>
              <input
                id="sap-notes"
                type="text"
                name="notes"
                defaultValue={allocation?.notes ?? ""}
                placeholder="e.g., Per placement confirmation email"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <Button variant="primary" type="submit">
              Update Allocation
            </Button>
          </form>
        </Card>
      )}

      {gridMembers.length > 0 && (
        <Card title="Build Week Arrival Grid">
          <p className="mb-4 text-base-content/60 text-sm">Who arrives when during build week, and their SAP status</p>
          <SapArrivalGrid members={gridMembers} dates={gridDates} />
        </Card>
      )}

      {canAssign && (
        <SapAssignmentForm
          members={unassignedMembers}
          year={currentYear}
          createAction={createAssignment.bind(null, token)}
          availableDays={availableDays}
        />
      )}

      {!readOnly && !canAssign && assignedCount > 0 && (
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
          <span>All SAPs have been assigned. Remove an assignment or increase the allocation to add more.</span>
        </div>
      )}

      <SapAssignmentsTable
        assignments={tableAssignments}
        year={currentYear}
        updateAction={readOnly ? undefined : updateAssignment.bind(null, token)}
        deleteAction={readOnly ? undefined : deleteAssignment.bind(null, token)}
      />
    </div>
  );
}
