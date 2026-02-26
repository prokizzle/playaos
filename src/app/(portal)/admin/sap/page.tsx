import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

import { SapArrivalGrid, type SapGridMember } from "./sap-arrival-grid";
import { SapAssignmentForm } from "./sap-assignment-form";
import { SapAssignmentsTable } from "./sap-assignments-table";
import { SapDayAllocations } from "./sap-day-allocations";

// --- Day Allocation Actions ---

async function addDayAllocation(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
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
  const supabase = await createServiceClient();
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
  const supabase = await createServiceClient();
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
  const supabase = await createServiceClient();
  const year = parseInt(formData.get("year") as string, 10);
  const totalAllocated = parseInt(formData.get("totalAllocated") as string, 10);
  const notes = formData.get("notes") as string;

  const { error } = await supabase.from("sap_allocations").upsert({
    year,
    total_allocated: totalAllocated,
    notes: notes || null,
  });

  if (error) {
    logError(error, { action: "updateAllocation" });
  }

  invalidate.adminSap();
}

// --- Assignment Actions ---

async function createAssignment(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const userId = formData.get("userId") as string;
  const year = parseInt(formData.get("year") as string, 10);
  const sapNumber = formData.get("sapNumber") as string;
  const vehicleDescription = formData.get("vehicleDescription") as string;
  const licensePlate = formData.get("licensePlate") as string;
  const arrivalDate = formData.get("arrivalDate") as string;
  const notes = formData.get("notes") as string;

  type SapAssignmentInsert = Database["public"]["Tables"]["sap_assignments"]["Insert"] & {
    sap_number?: string | null;
  };
  const payload: SapAssignmentInsert = {
    user_id: userId,
    year,
    sap_number: sapNumber || null,
    vehicle_description: vehicleDescription || null,
    license_plate: licensePlate || null,
    arrival_date: arrivalDate || null,
    notes: notes || null,
  };
  const { error } = await supabase.from("sap_assignments").insert(payload);

  if (error) {
    logError(error, { action: "createAssignment" });
  }

  invalidate.adminSap();
}

async function updateAssignment(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const assignmentId = formData.get("assignmentId") as string;
  const sapNumber = formData.get("sapNumber") as string;
  const vehicleDescription = formData.get("vehicleDescription") as string;
  const licensePlate = formData.get("licensePlate") as string;
  const arrivalDate = formData.get("arrivalDate") as string;
  const notes = formData.get("notes") as string;

  type SapAssignmentUpdate = Database["public"]["Tables"]["sap_assignments"]["Update"] & {
    sap_number?: string | null;
  };
  const updatePayload: SapAssignmentUpdate = {
    sap_number: sapNumber || null,
    vehicle_description: vehicleDescription || null,
    license_plate: licensePlate || null,
    arrival_date: arrivalDate || null,
    notes: notes || null,
  };
  const { error } = await supabase.from("sap_assignments").update(updatePayload).eq("id", assignmentId);

  if (error) {
    logError(error, { action: "updateAssignment" });
  }

  invalidate.adminSap();
}

async function deleteAssignment(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const assignmentId = formData.get("assignmentId") as string;

  const { error } = await supabase.from("sap_assignments").delete().eq("id", assignmentId);

  if (error) {
    logError(error, { action: "deleteAssignment" });
  }

  invalidate.adminSap();
}

// --- Page ---

export default async function AdminSapPage() {
  const supabase = await createServiceClient();
  const currentYear = new Date().getFullYear();

  // Get SAP allocation for current year (overall total)
  const { data: allocation } = await supabase.from("sap_allocations").select("*").eq("year", currentYear).single();

  // Get day-level allocations (not yet in generated types)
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

  // Get SAP assignments with member info
  const { data: rawAssignments } = await supabase
    .from("sap_assignments")
    .select(`
      id,
      user_id,
      year,
      vehicle_description,
      license_plate,
      arrival_date,
      notes,
      profile:profiles!user_id(id, name, email)
    `)
    .eq("year", currentYear)
    .order("created_at");

  const rawAssignmentsCast =
    (rawAssignments as unknown as Array<{
      id: string;
      user_id: string;
      year: number;
      vehicle_description: string | null;
      license_plate: string | null;
      arrival_date: string | null;
      notes: string | null;
      sap_number: string | null;
      profile: { id: string; name: string | null; email: string } | null;
    }>) ?? [];

  // Get build_arrival_date from member_camp_years for assignment members
  const assignmentUserIds = rawAssignmentsCast.map((a) => a.profile?.id ?? a.user_id);
  const { data: assignmentCampYears } = await supabase
    .from("member_camp_years")
    .select("user_id, build_arrival_date")
    .eq("year", currentYear)
    .in("user_id", assignmentUserIds.length > 0 ? assignmentUserIds : ["00000000-0000-0000-0000-000000000000"]);
  const buildArrivalMap = new Map((assignmentCampYears ?? []).map((cy) => [cy.user_id, cy.build_arrival_date]));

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
  const totalAllocated = hasDayAllocations ? totalFromDays : (allocation?.total_allocated ?? 0);
  const assignedCount = assignments.length;
  const remaining = totalAllocated - assignedCount;

  // Build available days for assignment form (days with remaining slots)
  const availableDays = dayAllocationData
    .filter((da) => da.remaining > 0)
    .map((da) => ({ date: da.accessDate, remaining: da.remaining }));

  // Get members who could be assigned
  const assignedUserIds = assignments.map((a) => a.user_id);
  const { data: availableMembers } = await supabase
    .from("profiles")
    .select("id, name, email")
    .or("status.eq.active,role.eq.member,role.eq.admin")
    .order("name");

  const unassignedMembers = (availableMembers?.filter((m) => !assignedUserIds.includes(m.id)) ?? []).map((m) => ({
    ...m,
    name: m.name ?? "Unknown",
  }));

  // Get members arriving during build week from member_camp_years
  const { data: buildCampYears } = await supabase
    .from("member_camp_years")
    .select("user_id, build_arrival_date")
    .eq("year", currentYear)
    .not("build_arrival_date", "is", null)
    .order("build_arrival_date");

  const buildUserIds = buildCampYears?.map((cy) => cy.user_id) ?? [];
  const buildDateMap = new Map((buildCampYears ?? []).map((cy) => [cy.user_id, cy.build_arrival_date]));

  const { data: buildProfiles } =
    buildUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, email")
          .eq("status", "active")
          .in("id", buildUserIds)
          .order("name")
      : { data: [] };

  const buildWeekMembers = (buildProfiles ?? [])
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

  for (const m of buildWeekMembers ?? []) {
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
                  defaultValue={allocation?.total_allocated ?? 0}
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
