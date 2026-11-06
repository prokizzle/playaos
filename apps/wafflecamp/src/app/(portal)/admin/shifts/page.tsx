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
import { ambiguousShiftYearMessage, isAmbiguousShiftYear } from "@/lib/playaos/domains/shift-event-scope";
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

/** The page shell when no single event can be listed: nothing to plan, publish or roster. */
function ShiftsUnavailable({ message }: { message: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title="Shift Calendar" />
      <div role="alert" className="alert alert-warning">
        <span>{message}</span>
      </div>
    </div>
  );
}

export default async function AdminShiftsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const params = await searchParams;
  const view = params.view ?? "planner";
  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");
  const playaos = getPlayaos(memberToken);
  // The camp's configured year, never the clock: it picks which event the page lists (ADR-132).
  // Without one there is no year to send, so nothing is listed, published or rostered.
  const year = await playaos.importantDates.getConfiguredActiveYear();
  if (year === null) {
    return (
      <ShiftsUnavailable message="No active camp year is configured, so there are no shifts to plan yet. Set the active camp year in PlayaOS first." />
    );
  }
  let pageData: Awaited<ReturnType<typeof playaos.shifts.getAdminPageData>>;
  let currentMember: Awaited<ReturnType<typeof getCurrentMember>>;
  try {
    [pageData, currentMember] = await Promise.all([playaos.shifts.getAdminPageData(year), getCurrentMember()]);
  } catch (error) {
    // A year with several events cannot be listed by year alone (409 EVENT_REQUIRED).
    if (isAmbiguousShiftYear(error)) return <ShiftsUnavailable message={ambiguousShiftYearMessage(year)} />;
    throw error;
  }
  const { eventStartDate, eventEndDate, shiftTypes, memberTagsMap } = pageData;
  const transformedShifts = pageData.shifts;

  // Publish and the roster act on the same year (and so the same event) the page lists (ADR-132).
  const publishForYear = publishShiftAssignments.bind(null, year);
  const fetchRosterForYear = fetchRosterWithQuotas.bind(null, year);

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
              <PublishShiftsButton onPublish={publishForYear} />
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
                <PublishShiftsButton onPublish={publishForYear} />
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
              fetchRoster: fetchRosterForYear,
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
              fetchRoster: fetchRosterForYear,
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
