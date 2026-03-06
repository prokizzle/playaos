import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { invalidate } from "@/lib/cache";
import { requireOrgContext } from "@/lib/auth/clerk";
import { logError } from "@/lib/errors/logger";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles, sapAllocations, sapAssignments } from "@/lib/drizzle/schema/schema";
import type { Database } from "@/types/database";

import { SapArrivalGrid, type SapGridMember } from "./sap-arrival-grid";
import { SapAssignmentForm } from "./sap-assignment-form";
import { SapAssignmentsTable } from "./sap-assignments-table";
import { SapDayAllocations } from "./sap-day-allocations";

// --- Day Allocation Actions ---
// sap_day_allocations is not yet in generated Drizzle schema; use supabase service client

async function addDayAllocation(formData: FormData) {
  "use server";
  const supabase = await (await import("@/lib/supabase/server")).createServiceClient();
  const year = parseInt(formData.get("year") as string, 10);
  const accessDate = formData.get("accessDate") as string;
  const slotsAvailable = parseInt(formData.get("slotsAvailable") as string, 10);
  const notes = formData.get("notes") as string;

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { error } = await (supabase as any).from("sap_day_allocations").insert({
    year,
    access_date: accessDate,
    slots_available: slotsAvailable,
    notes: notes || null,
  });

  if (error) {
    logError(error, { action: "addDayAllocation" });
  }

  invalidate.adminSap();
}

async function updateDayAllocation(formData: FormData) {
  "use server";
  const supabase = await (await import("@/lib/supabase/server")).createServiceClient();
  const allocationId = formData.get("allocationId") as string;
  const slotsAvailable = parseInt(formData.get("slotsAvailable") as string, 10);
  const notes = formData.get("notes") as string;

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { error } = await (supabase as any)
    .from("sap_day_allocations")
    .update({
      slots_available: slotsAvailable,
      notes: notes || null,
    })
    .eq("id", allocationId);

  if (error) {
    logError(error, { action: "updateDayAllocation" });
  }

  invalidate.adminSap();
}

async function deleteDayAllocation(formData: FormData) {
  "use server";
  const supabase = await (await import("@/lib/supabase/server")).createServiceClient();
  const allocationId = formData.get("allocationId") as string;

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { error } = await (supabase as any).from("sap_day_allocations").delete().eq("id", allocationId);

  if (error) {
    logError(error, { action: "deleteDayAllocation" });
  }

  invalidate.adminSap();
}

// --- Overall Allocation Action ---

async function updateAllocation(formData: FormData) {
  "use server";
  const { orgId } = await requireOrgContext();
  const year = parseInt(formData.get("year") as string, 10);
  const totalAllocated = parseInt(formData.get("totalAllocated") as string, 10);
  const notes = formData.get("notes") as string;

  try {
    await db
      .insert(sapAllocations)
      .values({ year, totalAllocated, notes: notes || null, orgId })
      .onConflictDoUpdate({ target: sapAllocations.year, set: { totalAllocated, notes: notes || null } });
  } catch (err) {
    logError(err, { action: "updateAllocation" });
  }

  invalidate.adminSap();
}

// --- Assignment Actions ---

async function createAssignment(formData: FormData) {
  "use server";
  const { orgId } = await requireOrgContext();
  const userId = formData.get("userId") as string;
  const year = parseInt(formData.get("year") as string, 10);
  const sapNumber = formData.get("sapNumber") as string;
  const vehicleDescription = formData.get("vehicleDescription") as string;
  const licensePlate = formData.get("licensePlate") as string;
  const arrivalDate = formData.get("arrivalDate") as string;
  const notes = formData.get("notes") as string;

  try {
    await db.insert(sapAssignments).values({
      userId,
      year,
      sapNumber: sapNumber || null,
      vehicleDescription: vehicleDescription || null,
      licensePlate: licensePlate || null,
      arrivalDate: arrivalDate || null,
      notes: notes || null,
      orgId,
    });
  } catch (err) {
    logError(err, { action: "createAssignment" });
  }

  invalidate.adminSap();
}

async function updateAssignment(formData: FormData) {
  "use server";
  const assignmentId = formData.get("assignmentId") as string;
  const sapNumber = formData.get("sapNumber") as string;
  const vehicleDescription = formData.get("vehicleDescription") as string;
  const licensePlate = formData.get("licensePlate") as string;
  const arrivalDate = formData.get("arrivalDate") as string;
  const notes = formData.get("notes") as string;

  try {
    await db.update(sapAssignments).set({
      sapNumber: sapNumber || null,
      vehicleDescription: vehicleDescription || null,
      licensePlate: licensePlate || null,
      arrivalDate: arrivalDate || null,
      notes: notes || null,
    }).where(eq(sapAssignments.id, assignmentId));
  } catch (err) {
    logError(err, { action: "updateAssignment" });
  }

  invalidate.adminSap();
}

async function deleteAssignment(formData: FormData) {
  "use server";
  const assignmentId = formData.get("assignmentId") as string;

  try {
    await db.delete(sapAssignments).where(eq(sapAssignments.id, assignmentId));
  } catch (err) {
    logError(err, { action: "deleteAssignment" });
  }

  invalidate.adminSap();
}

// --- Page ---

export default async function AdminSapPage() {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Get SAP allocation for current year (overall total) via Drizzle
  const allocation = await db.query.sapAllocations.findFirst({
    where: and(eq(sapAllocations.year, currentYear), eq(sapAllocations.orgId, orgId)),
  });

  // Get day-level allocations (not yet in generated types) via supabase
  const supabase = await (await import("@/lib/supabase/server")).createServiceClient();
  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { data: rawDayAllocations } = await (supabase as any)
    .from("sap_day_allocations")
    .select("*")
    .eq("year", currentYear)
    .order("access_date");

  const dayAllocations =
    (rawDayAllocations as Array<{
      id: string;
      year: number;
      access_date: string;
      slots_available: number;
      notes: string | null;
    }>) ?? [];

  // Get SAP assignments with member info via db.select to avoid TypeScript recursion
  const sapProfileAlias = alias(profiles, "sap_profiles");
  const rawAssignments = await db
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
    .leftJoin(sapProfileAlias, eq(sapAssignments.userId, sapProfileAlias.id))
    .where(and(eq(sapAssignments.year, currentYear), eq(sapAssignments.orgId, orgId)))
    .orderBy(asc(sapAssignments.createdAt));

  const rawAssignmentsCast = rawAssignments.map((a) => ({
    id: a.id,
    user_id: a.userId,
    year: a.year,
    vehicle_description: a.vehicleDescription,
    license_plate: a.licensePlate,
    arrival_date: a.arrivalDate,
    notes: a.notes,
    sap_number: a.sapNumber,
    profile: a.profileId ? { id: a.profileId, name: a.profileName, email: a.profileEmail ?? "" } : null,
  }));

  // Get build_arrival_date from member_camp_years for assignment members
  const assignmentUserIds = rawAssignmentsCast.map((a) => a.profile?.id ?? a.user_id);
  let assignmentCampYears: { userId: string; buildArrivalDate: string | null }[] = [];
  if (assignmentUserIds.length > 0) {
    assignmentCampYears = await db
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

  // Compute per-day assigned counts
  const assignedPerDay = new Map<string, number>();
  for (const a of assignments) {
    if (a.arrival_date) {
      assignedPerDay.set(a.arrival_date, (assignedPerDay.get(a.arrival_date) ?? 0) + 1);
    }
  }

  // Build day allocation data for the UI
  const dayAllocationData = dayAllocations.map((da) => ({
    id: da.id,
    accessDate: da.access_date,
    slotsAvailable: da.slots_available,
    assignedCount: assignedPerDay.get(da.access_date) ?? 0,
    remaining: da.slots_available - (assignedPerDay.get(da.access_date) ?? 0),
    notes: da.notes,
  }));

  // Compute totals from day allocations (if any exist, use them; otherwise fall back to sap_allocations)
  const hasDayAllocations = dayAllocations.length > 0;
  const totalFromDays = dayAllocations.reduce((sum, da) => sum + da.slots_available, 0);
  const totalAllocated = hasDayAllocations ? totalFromDays : (allocation?.totalAllocated ?? 0);
  const assignedCount = assignments.length;
  const remaining = totalAllocated - assignedCount;

  // Build available days for assignment form (days with remaining slots)
  const availableDays = dayAllocationData
    .filter((da) => da.remaining > 0)
    .map((da) => ({ date: da.accessDate, remaining: da.remaining }));

  // Get members who could be assigned
  const assignedUserIds = assignments.map((a) => a.user_id);
  const availableMembers = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), or(eq(profiles.status, "active"), eq(profiles.role, "member"), eq(profiles.role, "admin"))))
    .orderBy(asc(profiles.name));

  const unassignedMembers = availableMembers
    .filter((m) => !assignedUserIds.includes(m.id))
    .map((m) => ({ ...m, name: m.name ?? "Unknown" }));

  // Get members arriving during build week from member_camp_years
  const buildCampYears = await db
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

  let buildProfiles: { id: string; name: string | null; email: string }[] = [];
  if (buildUserIds.length > 0) {
    buildProfiles = await db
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

  // Build SAP grid data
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

  // Prepare serializable assignment data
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

      {/* Allocation Stats */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card border bg-base-100">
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

      {/* Day-level Distribution */}
      <SapDayAllocations
        dayAllocations={dayAllocationData}
        year={currentYear}
        addAction={addDayAllocation}
        updateAction={updateDayAllocation}
        deleteAction={deleteDayAllocation}
      />

      {/* Overall Allocation Fallback (shown when no day allocations exist) */}
      {!hasDayAllocations && (
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b p-6">
            <h2 className="font-semibold text-lg">Overall Allocation</h2>
            <p className="mt-1 text-base-content/60 text-sm">
              Set a total SAP count, or use the day-level distribution above for per-day control.
            </p>
          </div>
          <div className="p-6">
            <form action={updateAllocation} className="flex flex-wrap items-end gap-4">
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
                  className="input input-bordered w-24"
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
                  className="input input-bordered w-full"
                />
              </fieldset>
              <button type="submit" className="btn btn-primary">
                Update Allocation
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Arrival Grid */}
      {gridMembers.length > 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b p-6">
            <h2 className="font-semibold text-lg">Build Week Arrival Grid</h2>
            <p className="mt-1 text-base-content/60 text-sm">
              Who arrives when during build week, and their SAP status
            </p>
          </div>
          <div className="p-6">
            <SapArrivalGrid members={gridMembers} dates={gridDates} />
          </div>
        </div>
      )}

      {/* New Assignment Form */}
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

      {/* Current Assignments */}
      <SapAssignmentsTable
        assignments={tableAssignments}
        updateAction={updateAssignment}
        deleteAction={deleteAssignment}
      />
    </div>
  );
}
