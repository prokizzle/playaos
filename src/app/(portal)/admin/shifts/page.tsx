import { BulkCreateShiftsDialog } from "@/components/admin/bulk-create-shifts-dialog";
import { BulkEditShiftsDialog } from "@/components/admin/bulk-edit-shifts-dialog";
import { CreateShiftDialog, type CreateShiftDialogActions } from "@/components/admin/create-shift-dialog";
import { ExportShiftsButton } from "@/components/admin/export-shifts-button";
import { ManageShiftTypesDialog } from "@/components/admin/manage-shift-types-dialog";
import { PublishShiftsButton } from "@/components/admin/publish-shifts-button";
import { ShiftDayPlannerView } from "@/components/admin/shift-day-planner-view";
import { ShiftSpreadsheetView } from "@/components/admin/shift-spreadsheet-view";
import { getCampServices } from "@/lib/camp-services";
import { getShiftRoles } from "@/lib/shifts/roles";
import { createClient } from "@/lib/supabase/server";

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
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: allImportantDates } = await supabase
    .from("important_dates")
    .select("date, title, category")
    .eq("year", year)
    .order("date", { ascending: true });

  const eventDates = allImportantDates?.filter((d) => d.category === "event") || [];
  const eventStartDate = eventDates?.[0]?.date || null;
  const eventEndDate = eventDates?.[eventDates.length - 1]?.date || null;

  const importantDates = (allImportantDates || []).map((d) => ({
    date: d.date,
    title: d.title,
    category: d.category,
  }));

  const shiftRolesForUI = (await getShiftRoles()).map((r) => ({
    value: r.slug,
    label: r.label,
    group: r.role_group,
    isLead: r.is_lead_role,
  }));

  const campServices = await getCampServices(false);
  const { data: shiftTypes } = await supabase
    .from("shift_types")
    .select("id, name, description, duration_hours, quota_category, service_id")
    .order("name");

  const { data: shifts } = await supabase
    .from("shifts")
    .select(`
      id,
      shift_date,
      start_time,
      end_time,
      max_slots,
      notes,
      is_published,
      shift_type:shift_types(name),
      shift_signups(
        id,
        user_id,
        status,
        role,
        force_assigned,
        profile:profiles!shift_signups_user_id_fkey(name, dietary_restrictions)
      )
    `)
    .eq("year", year)
    .order("shift_date", { ascending: true });

  // Fetch member tags for grouping in shift detail view
  const { data: tagAssignments } = await supabase
    .from("member_tag_assignments")
    .select("user_id, tag:member_tags(name, color)");

  const memberTagsMap: Record<string, { name: string; color: string }[]> = {};
  for (const ta of tagAssignments || []) {
    const tag = ta.tag as { name: string; color: string | null } | null;
    if (!tag) continue;
    if (!memberTagsMap[ta.user_id]) memberTagsMap[ta.user_id] = [];
    memberTagsMap[ta.user_id].push({ name: tag.name, color: tag.color ?? "neutral" });
  }

  const transformedShifts =
    shifts?.map((s) => ({
      id: s.id,
      shift_date: s.shift_date,
      start_time: s.start_time ?? "09:00",
      end_time: s.end_time ?? "11:00",
      max_slots: s.max_slots ?? 2,
      notes: s.notes ?? undefined,
      is_published: s.is_published ?? false,
      shift_type_name: s.shift_type?.name || "Unknown",
      signups: s.shift_signups.map((su) => ({
        id: su.id,
        user_id: su.user_id,
        member_name: su.profile?.name || "Unknown",
        status: su.status ?? "signed_up",
        role: su.role ?? "volunteer",
        force_assigned: su.force_assigned ?? false,
        dietary_restrictions: su.profile?.dietary_restrictions ?? null,
      })),
    })) || [];

  const shiftDialogActions: CreateShiftDialogActions = {
    create: createShift,
  };

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>

        {/* Desktop action buttons */}
        <div className="hidden flex-wrap gap-2 md:flex">
          <PublishShiftsButton onPublish={publishShiftAssignments} />
          <ExportShiftsButton shifts={transformedShifts} shiftRoles={shiftRolesForUI} />
          <ManageShiftTypesDialog
            shiftTypes={(shiftTypes || []).map((t) => ({
              ...t,
              duration_hours: t.duration_hours ?? 2,
              service_id: t.service_id ?? undefined,
            }))}
            campServices={campServices}
            onCreate={createShiftType}
            onUpdate={updateShiftType}
            onDelete={deleteShiftType}
          />
          <BulkEditShiftsDialog
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            onClearDay={clearShiftsForDate}
            onCopyDay={copyShiftDay}
          />
          <BulkCreateShiftsDialog
            shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            onBulkCreate={bulkCreateShifts}
          />
          <CreateShiftDialog
            shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            actions={shiftDialogActions}
          />
        </div>

        {/* Mobile dropdown */}
        <div className="dropdown dropdown-end md:hidden">
          <button type="button" tabIndex={0} className="btn btn-outline btn-sm">
            Actions
          </button>
          <div className="dropdown-content z-10 mt-1 flex flex-col gap-1 rounded-box bg-base-100 p-2 shadow">
            <PublishShiftsButton onPublish={publishShiftAssignments} />
            <ExportShiftsButton shifts={transformedShifts} shiftRoles={shiftRolesForUI} />
            <ManageShiftTypesDialog
              shiftTypes={(shiftTypes || []).map((t) => ({
                ...t,
                duration_hours: t.duration_hours ?? 2,
                service_id: t.service_id ?? undefined,
              }))}
              campServices={campServices}
              onCreate={createShiftType}
              onUpdate={updateShiftType}
              onDelete={deleteShiftType}
            />
            <BulkEditShiftsDialog
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              onClearDay={clearShiftsForDate}
              onCopyDay={copyShiftDay}
            />
            <BulkCreateShiftsDialog
              shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              onBulkCreate={bulkCreateShifts}
            />
            <CreateShiftDialog
              shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              actions={shiftDialogActions}
            />
          </div>
        </div>
      </div>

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
          shiftRoles={shiftRolesForUI}
          fetchRoster={fetchRosterWithQuotas}
          onRemoveSignup={removeShiftSignup}
          onAssignMember={assignUserToShift}
          onDeleteShift={deleteShift}
          onUpdateShift={updateShift}
          onUpdateRole={updateSignupRole}
          fetchAvailableMembers={getAvailableMembersForShift}
          memberTags={memberTagsMap}
          currentUserId={user?.id}
        />
      ) : (
        <ShiftSpreadsheetView
          shifts={transformedShifts}
          shiftRoles={shiftRolesForUI}
          eventStartDate={eventStartDate ?? undefined}
          eventEndDate={eventEndDate ?? undefined}
          importantDates={importantDates}
          onRemoveSignup={removeShiftSignup}
          onAssignMember={assignUserToShift}
          onDeleteShift={deleteShift}
          onUpdateShift={updateShift}
          onUpdateRole={updateSignupRole}
          fetchAvailableMembers={getAvailableMembersForShift}
          fetchAvailableShelters={getAvailableSheltersForShift}
          onAssignShelter={assignShelterToShift}
          fetchRoster={fetchRosterWithQuotas}
          memberTags={memberTagsMap}
          currentUserId={user?.id}
        />
      )}
    </div>
  );
}
