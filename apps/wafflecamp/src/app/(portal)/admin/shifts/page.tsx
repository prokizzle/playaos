import { redirect } from "next/navigation";

import { BulkCreateShiftsDialog } from "@/components/admin/bulk-create-shifts-dialog";
import { BulkEditShiftsDialog } from "@/components/admin/bulk-edit-shifts-dialog";
import { CreateShiftDialog, type CreateShiftDialogActions } from "@/components/admin/create-shift-dialog";
import { ExportShiftsButton } from "@/components/admin/export-shifts-button";
import { ManageShiftTypesDialog } from "@/components/admin/manage-shift-types-dialog";
import { PublishShiftsButton } from "@/components/admin/publish-shifts-button";
import { type ShiftDayPlannerActions, ShiftDayPlannerView } from "@/components/admin/shift-day-planner-view";
import { type ShiftSpreadsheetActions, ShiftSpreadsheetView } from "@/components/admin/shift-spreadsheet-view";
import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getCurrentMember } from "@/lib/playaos/current-member";
import { getMemberToken } from "@/lib/playaos/token";

import {
  assignShelterToShift,
  assignUserToShift,
  bulkCreateShifts,
  clearShiftsForDate,
  copyShiftDay,
  createShift,
  createShiftType,
  deleteShift,
  deleteShiftType,
  fetchRosterWithQuotas,
  getAvailableMembersForShift,
  getAvailableSheltersForShift,
  publishShiftAssignments,
  removeShiftSignup,
  updateShift,
  updateShiftType,
  updateSignupRole,
} from "./actions";

export default async function AdminShiftsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const params = await searchParams;
  const view = params.view ?? "planner";
  const year = new Date().getFullYear();
  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");
  const playaos = getPlayaos(memberToken);
  const [pageData, currentMember] = await Promise.all([playaos.shifts.getAdminPageData(year), getCurrentMember()]);
  const { eventStartDate, eventEndDate, shiftTypes, memberTagsMap } = pageData;
  const transformedShifts = pageData.shifts;

  const shiftDialogActions: CreateShiftDialogActions = {
    create: createShift,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shift Calendar"
        actions={
          <>
            {/* Primary action — always visible */}
            <CreateShiftDialog
              shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              actions={shiftDialogActions}
            />

            {/* Desktop: secondary actions inline */}
            <div className="hidden flex-wrap gap-2 lg:flex">
              <BulkCreateShiftsDialog
                shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
                eventStartDate={eventStartDate ?? undefined}
                eventEndDate={eventEndDate ?? undefined}
                onBulkCreate={bulkCreateShifts}
              />
              <BulkEditShiftsDialog
                eventStartDate={eventStartDate ?? undefined}
                eventEndDate={eventEndDate ?? undefined}
                onClearDay={clearShiftsForDate}
                onCopyDay={copyShiftDay}
              />
              <ManageShiftTypesDialog
                shiftTypes={(shiftTypes || []).map((t) => ({
                  ...t,
                  duration_hours: t.duration_hours ?? 2,
                }))}
                onCreate={createShiftType}
                onUpdate={updateShiftType}
                onDelete={deleteShiftType}
              />
              <ExportShiftsButton shifts={transformedShifts} />
              <PublishShiftsButton onPublish={publishShiftAssignments} />
            </div>

            {/* Mobile/tablet: secondary actions in dropdown */}
            <div className="dropdown dropdown-end lg:hidden">
              <button type="button" tabIndex={0} className="btn btn-outline btn-sm">
                More
              </button>
              <div className="dropdown-content z-10 mt-1 flex w-48 flex-col gap-1 rounded-box bg-base-100 p-2 shadow">
                <BulkCreateShiftsDialog
                  shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
                  eventStartDate={eventStartDate ?? undefined}
                  eventEndDate={eventEndDate ?? undefined}
                  onBulkCreate={bulkCreateShifts}
                />
                <BulkEditShiftsDialog
                  eventStartDate={eventStartDate ?? undefined}
                  eventEndDate={eventEndDate ?? undefined}
                  onClearDay={clearShiftsForDate}
                  onCopyDay={copyShiftDay}
                />
                <ManageShiftTypesDialog
                  shiftTypes={(shiftTypes || []).map((t) => ({
                    ...t,
                    duration_hours: t.duration_hours ?? 2,
                  }))}
                  onCreate={createShiftType}
                  onUpdate={updateShiftType}
                  onDelete={deleteShiftType}
                />
                <ExportShiftsButton shifts={transformedShifts} />
                <PublishShiftsButton onPublish={publishShiftAssignments} />
              </div>
            </div>
          </>
        }
      />

      {!eventStartDate && (
        <p className="text-base-content/60 text-sm">
          No event dates configured. Add dates with category &quot;event&quot; in{" "}
          <a href="/admin/settings/dates" className="underline">
            Settings → Dates
          </a>{" "}
          to constrain the calendar.
        </p>
      )}

      {/* View Toggle */}
      <div className="tabs tabs-boxed w-fit">
        <a href="/admin/shifts?view=planner" className={`tab ${view === "planner" ? "tab-active" : ""}`}>
          Day Planner
        </a>
        <a href="/admin/shifts?view=calendar" className={`tab ${view === "calendar" ? "tab-active" : ""}`}>
          Calendar
        </a>
      </div>

      {view === "planner" ? (
        <ShiftDayPlannerView
          shifts={transformedShifts}
          actions={
            {
              fetchRoster: fetchRosterWithQuotas,
              onRemoveSignup: removeShiftSignup,
              onAssignMember: assignUserToShift,
              fetchAvailableMembers: getAvailableMembersForShift,
            } satisfies ShiftDayPlannerActions
          }
          memberTags={memberTagsMap}
          currentUserId={currentMember?.id}
        />
      ) : (
        <ShiftSpreadsheetView
          shifts={transformedShifts}
          eventStartDate={eventStartDate ?? undefined}
          eventEndDate={eventEndDate ?? undefined}
          actions={
            {
              fetchRoster: fetchRosterWithQuotas,
              onRemoveSignup: removeShiftSignup,
              onAssignMember: assignUserToShift,
              onDeleteShift: deleteShift,
              onUpdateShift: updateShift,
              onUpdateRole: updateSignupRole,
              fetchAvailableMembers: getAvailableMembersForShift,
              fetchAvailableShelters: getAvailableSheltersForShift,
              onAssignShelter: assignShelterToShift,
            } satisfies ShiftSpreadsheetActions
          }
          memberTags={memberTagsMap}
          currentUserId={currentMember?.id}
        />
      )}
    </div>
  );
}
