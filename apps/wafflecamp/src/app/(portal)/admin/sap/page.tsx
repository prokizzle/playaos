import { PageHeader } from "@/components/page-header";

import {
  addDayAllocation,
  createAssignment,
  deleteAssignment,
  deleteDayAllocation,
  updateAllocation,
  updateAssignment,
  updateDayAllocation,
} from "./actions";
import { getAdminSapPageData } from "./data";
import { SapArrivalGrid } from "./sap-arrival-grid";
import { SapAssignmentForm } from "./sap-assignment-form";
import { SapAssignmentsTable } from "./sap-assignments-table";
import { SapDayAllocations } from "./sap-day-allocations";
import { SapOverallAllocationForm } from "./sap-overall-allocation-form";

export default async function AdminSapPage() {
  const {
    currentYear,
    allocation,
    dayAllocationData,
    hasDayAllocations,
    totalAllocated,
    assignedCount,
    remaining,
    availableDays,
    unassignedMembers,
    gridMembers,
    gridDates,
    tableAssignments,
  } = await getAdminSapPageData();

  const canAssign = remaining > 0 && unassignedMembers.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Early Arrival Passes"
        subtitle={`Manage Staff Access Passes (SAPs) for build week ${currentYear}`}
      />

      {/* Allocation Stats */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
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
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <h2 className="font-semibold text-lg">Overall Allocation</h2>
            <p className="mt-1 text-base-content/60 text-sm">
              Set a total SAP count, or use the day-level distribution above for per-day control.
            </p>
          </div>
          <div className="card-body">
            <SapOverallAllocationForm
              year={currentYear}
              defaultTotal={allocation?.total_allocated ?? 0}
              defaultNotes={allocation?.notes ?? ""}
              updateAction={updateAllocation}
            />
          </div>
        </div>
      )}

      {/* Arrival Grid */}
      {gridMembers.length > 0 && (
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <h2 className="font-semibold text-lg">Build Week Arrival Grid</h2>
            <p className="mt-1 text-base-content/60 text-sm">
              Who arrives when during build week, and their SAP status
            </p>
          </div>
          <div className="card-body">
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
