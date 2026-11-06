import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { requireEventFeature } from "@/lib/event-features";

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

function requireLegacyYear(year: number | null): number {
  if (year === null) throw new Error("Legacy SAP record is missing its year");
  return year;
}

export default async function AdminSapPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();
  await requireEventFeature("ShelterManagement", "admin");

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">Early Arrival Passes</h1>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable SAPs.</p>
        </Card>
      </div>
    );
  }
  const currentYear = activeYear.year;

  const allocation = await dbAdmin.query.sapAllocations.findFirst({
    where: and(isNull(sapAllocations.eventId), eq(sapAllocations.year, currentYear), eq(sapAllocations.orgId, orgId)),
  });

  const rawDayAllocations = await dbAdmin
    .select({
      id: sapDayAllocations.id,
      year: sapDayAllocations.year,
      accessDate: sapDayAllocations.accessDate,
      slotsAvailable: sapDayAllocations.slotsAvailable,
      notes: sapDayAllocations.notes,
    })
    .from(sapDayAllocations)
    .where(
      and(
        isNull(sapDayAllocations.eventId),
        eq(sapDayAllocations.year, currentYear),
        eq(sapDayAllocations.orgId, orgId),
      ),
    )
    .orderBy(asc(sapDayAllocations.accessDate));

  const dayAllocations = rawDayAllocations.map((da) => ({
    id: da.id,
    year: requireLegacyYear(da.year),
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
      year: sapAssignments.year,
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
    .where(and(isNull(sapAssignments.eventId), eq(sapAssignments.year, currentYear), eq(sapAssignments.orgId, orgId)))
    .orderBy(asc(sapAssignments.createdAt));

  const rawAssignmentsCast = rawAssignments.map((a) => ({
    id: a.id,
    user_id: a.userId,
    year: requireLegacyYear(a.year),
    vehicle_description: a.vehicleDescription,
    license_plate: a.licensePlate,
    arrival_date: a.arrivalDate,
    notes: a.notes,
    sap_number: a.sapNumber,
    profile: a.profileId ? { id: a.profileId, name: a.profileName, email: a.profileEmail ?? "" } : null,
  }));

  const assignmentUserIds = rawAssignmentsCast.map((a) => a.profile?.id ?? a.user_id);
  let assignmentCampYears: { userId: string; buildArrivalDate: string | null }[] = [];
  if (assignmentUserIds.length > 0) {
    assignmentCampYears = await dbAdmin
      .select({ userId: memberCampYears.userId, buildArrivalDate: memberCampYears.buildArrivalDate })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, orgId),
          inArray(memberCampYears.userId, assignmentUserIds),
        ),
      );
  }
  const buildArrivalMap = new Map(assignmentCampYears.map((cy) => [cy.userId, cy.buildArrivalDate]));

  const assignments = rawAssignmentsCast.map((a) => ({
    ...a,
    profile: a.profile ? { ...a.profile, build_arrival_date: buildArrivalMap.get(a.profile.id) ?? null } : null,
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

  const assignedUserIds = assignments.map((a) => a.user_id);
  const availableMembers = await dbAdmin
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        or(eq(profiles.status, "active"), eq(profiles.role, "member"), eq(profiles.role, "admin")),
      ),
    )
    .orderBy(asc(profiles.name));

  const unassignedMembers = availableMembers
    .filter((m) => !assignedUserIds.includes(m.id))
    .map((m) => ({ ...m, name: m.name ?? "Unknown" }));

  const buildCampYears = await dbAdmin
    .select({ userId: memberCampYears.userId, buildArrivalDate: memberCampYears.buildArrivalDate })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
        isNotNull(memberCampYears.buildArrivalDate),
      ),
    )
    .orderBy(asc(memberCampYears.buildArrivalDate));

  const buildUserIds = buildCampYears.map((cy) => cy.userId);
  const buildDateMap = new Map(buildCampYears.map((cy) => [cy.userId, cy.buildArrivalDate]));

  let buildProfiles: { id: string; name: string | null; email: string | null }[] = [];
  if (buildUserIds.length > 0) {
    buildProfiles = await dbAdmin
      .select({ id: profiles.id, name: profiles.name, email: profiles.email })
      .from(profiles)
      .where(and(eq(profiles.status, "active"), eq(profiles.orgId, orgId), inArray(profiles.id, buildUserIds)))
      .orderBy(asc(profiles.name));
  }

  const buildWeekMembers = buildProfiles
    .map((p) => ({
      ...p,
      build_arrival_date: buildDateMap.get(p.id) ?? null,
    }))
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

  const canAssign = remaining > 0 && unassignedMembers.length > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Early Arrival Passes</h1>
        <p className="text-base-content/60">Manage Staff Access Passes (SAPs) for build week {currentYear}</p>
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

      <SapDayAllocations
        dayAllocations={dayAllocationData}
        year={currentYear}
        addAction={addDayAllocation}
        updateAction={updateDayAllocation}
        deleteAction={deleteDayAllocation}
      />

      {!hasDayAllocations && (
        <Card title="Overall Allocation">
          <p className="mb-4 text-base-content/60 text-sm">
            Set a total SAP count, or use the day-level distribution above for per-day control.
          </p>
          <form
            action={async (fd: FormData) => {
              "use server";
              await updateAllocation(fd);
            }}
            className="flex flex-wrap items-end gap-4"
          >
            <input type="hidden" name="year" value={currentYear} />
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
          createAction={createAssignment}
          availableDays={availableDays}
        />
      )}

      {!canAssign && assignedCount > 0 && (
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
        updateAction={updateAssignment}
        deleteAction={deleteAssignment}
      />
    </div>
  );
}
