import { dbAdmin } from "@playa-os/db/client";
import {
  importantDates,
  memberTagAssignments,
  memberTags,
  profiles,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getCampServices } from "@playa-os/portal-data/camp-services";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getShiftRoles } from "@playa-os/portal-data/shifts/roles";
import { getEventDateBounds } from "@playa-os/portal-data/shifts/utils";
import { BulkCreateShiftsDialog } from "@playa-os/portal-ui/admin/bulk-create-shifts-dialog";
import { BulkEditShiftsDialog } from "@playa-os/portal-ui/admin/bulk-edit-shifts-dialog";
import { CreateShiftDialog, type CreateShiftDialogActions } from "@playa-os/portal-ui/admin/create-shift-dialog";
import { ExportShiftsButton } from "@playa-os/portal-ui/admin/export-shifts-button";
import { ManageShiftTypesDialog } from "@playa-os/portal-ui/admin/manage-shift-types-dialog";
import { NotifyMembersButton } from "@playa-os/portal-ui/admin/notify-members-button";
import { ShiftDayPlannerView } from "@playa-os/portal-ui/admin/shift-day-planner-view";
import { ShiftSpreadsheetView } from "@playa-os/portal-ui/admin/shift-spreadsheet-view";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, eq, inArray } from "drizzle-orm";

import { requireEventFeature } from "@/lib/event-features";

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
  notifyAssignedMembers,
  removeShiftSignup,
  updateShift,
  updateShiftType,
  updateSignupRole,
} from "./actions";

interface SecondaryActionsProps {
  className?: string;
  onNotify: typeof notifyAssignedMembers;
  shifts: Array<{
    id: string;
    shift_date: string;
    start_time: string;
    end_time: string;
    max_slots: number;
    notes?: string;
    is_published: boolean;
    shift_type_name: string;
    signups: Array<{
      id: string;
      user_id: string;
      member_name: string;
      status: string;
      role: string;
      force_assigned: boolean;
      dietary_restrictions: string[] | null;
    }>;
  }>;
  shiftRoles: Array<{ value: string; label: string; group: string; isLead: boolean }>;
  shiftTypes: Array<{
    id: string;
    name: string;
    description: string | null;
    duration_hours: number;
    service_id?: string;
  }>;
  campServices: Array<{ id: string; slug: string; name: string; has_shifts: boolean }>;
  onCreate: typeof createShiftType;
  onUpdate: typeof updateShiftType;
  onDelete: typeof deleteShiftType;
  eventStartDate?: string;
  eventEndDate?: string;
  onClearDay: typeof clearShiftsForDate;
  onCopyDay: typeof copyShiftDay;
  onBulkCreate: typeof bulkCreateShifts;
}

function SecondaryActions({
  className,
  onNotify,
  shifts,
  shiftRoles,
  shiftTypes,
  campServices,
  onCreate,
  onUpdate,
  onDelete,
  eventStartDate,
  eventEndDate,
  onClearDay,
  onCopyDay,
  onBulkCreate,
}: SecondaryActionsProps) {
  return (
    <div className={className}>
      <NotifyMembersButton onNotify={onNotify} />
      <ExportShiftsButton shifts={shifts} shiftRoles={shiftRoles} />
      <ManageShiftTypesDialog
        shiftTypes={shiftTypes}
        campServices={campServices}
        onCreate={onCreate}
        onUpdate={onUpdate}
        onDelete={onDelete}
      />
      <BulkEditShiftsDialog
        eventStartDate={eventStartDate}
        eventEndDate={eventEndDate}
        onClearDay={onClearDay}
        onCopyDay={onCopyDay}
      />
      <BulkCreateShiftsDialog
        shiftTypes={shiftTypes}
        eventStartDate={eventStartDate}
        eventEndDate={eventEndDate}
        onBulkCreate={onBulkCreate}
      />
    </div>
  );
}

export default async function AdminShiftsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; focus?: string }>;
}) {
  const params = await searchParams;
  const view = params.view ?? "planner";
  const focusShiftId = params.focus?.trim() || undefined;
  const { orgId, userId } = await requireAdminContext();
  await requireEventFeature("ShiftScheduling", "admin");

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to manage shifts.</p>
        </Card>
      </div>
    );
  }
  const year = activeYear.year;

  const allImportantDates = await dbAdmin
    .select({
      date: importantDates.date,
      endDate: importantDates.endDate,
      title: importantDates.title,
      category: importantDates.category,
    })
    .from(importantDates)
    .where(and(eq(importantDates.year, year), eq(importantDates.orgId, orgId)))
    .orderBy(asc(importantDates.date));

  // Multi-day events store their last day in end_date, so the shift-creation max must use it —
  // otherwise a single "Gate Opens" row (date=Aug 30, end_date=Sep 7) caps shifts at Aug 30.
  const { start: eventStartDate, end: eventEndDate } = getEventDateBounds(allImportantDates);

  const importantDatesList = allImportantDates.map((d) => ({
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

  const campServices = await getCampServices(orgId, false);

  const shiftTypesRaw = await dbAdmin
    .select({
      id: shiftTypes.id,
      name: shiftTypes.name,
      description: shiftTypes.description,
      durationHours: shiftTypes.durationHours,
      serviceId: shiftTypes.serviceId,
    })
    .from(shiftTypes)
    .where(eq(shiftTypes.orgId, orgId))
    .orderBy(asc(shiftTypes.name));

  const shiftTypesList = shiftTypesRaw.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    duration_hours: t.durationHours ? Number(t.durationHours) : 2,
    service_id: t.serviceId ?? undefined,
  }));

  const shiftsData = await dbAdmin
    .select({
      id: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      maxSlots: shifts.maxSlots,
      notes: shifts.notes,
      isPublished: shifts.isPublished,
      shiftTypeName: shiftTypes.name,
    })
    .from(shifts)
    .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
    .where(and(eq(shifts.year, year), eq(shifts.orgId, orgId)))
    .orderBy(asc(shifts.shiftDate));

  const shiftIds = shiftsData.map((s) => s.id);

  const signupsData =
    shiftIds.length > 0
      ? await dbAdmin
          .select({
            id: shiftSignups.id,
            shiftId: shiftSignups.shiftId,
            userId: shiftSignups.userId,
            status: shiftSignups.status,
            role: shiftSignups.role,
            forceAssigned: shiftSignups.forceAssigned,
            profileName: profiles.name,
            profileDietaryRestrictions: profiles.dietaryRestrictions,
          })
          .from(shiftSignups)
          .leftJoin(profiles, eq(shiftSignups.userId, profiles.id))
          .where(inArray(shiftSignups.shiftId, shiftIds))
      : [];

  const signupsByShiftId = new Map<string, typeof signupsData>();
  for (const su of signupsData) {
    if (!signupsByShiftId.has(su.shiftId)) signupsByShiftId.set(su.shiftId, []);
    signupsByShiftId.get(su.shiftId)?.push(su);
  }

  const tagData = await dbAdmin
    .select({
      userId: memberTagAssignments.userId,
      tagName: memberTags.name,
      tagColor: memberTags.color,
    })
    .from(memberTagAssignments)
    .leftJoin(memberTags, eq(memberTagAssignments.tagId, memberTags.id))
    .where(eq(memberTagAssignments.orgId, orgId));

  const memberTagsMap: Record<string, { name: string; color: string }[]> = {};
  for (const ta of tagData) {
    if (!ta.tagName) continue;
    if (!memberTagsMap[ta.userId]) memberTagsMap[ta.userId] = [];
    memberTagsMap[ta.userId].push({ name: ta.tagName, color: ta.tagColor ?? "neutral" });
  }

  const transformedShifts = shiftsData.map((s) => ({
    id: s.id,
    shift_date: s.shiftDate,
    start_time: s.startTime ?? "09:00",
    end_time: s.endTime ?? "11:00",
    max_slots: s.maxSlots ?? 2,
    notes: s.notes ?? undefined,
    is_published: s.isPublished ?? false,
    shift_type_name: s.shiftTypeName || "Unknown",
    signups: (signupsByShiftId.get(s.id) ?? []).map((su) => ({
      id: su.id,
      user_id: su.userId,
      member_name: su.profileName || "Unknown",
      status: su.status ?? "signed_up",
      role: su.role ?? "volunteer",
      force_assigned: su.forceAssigned ?? false,
      dietary_restrictions: su.profileDietaryRestrictions ?? null,
    })),
  }));

  const shiftDialogActions: CreateShiftDialogActions = {
    create: createShift,
  };

  const secondaryActionsProps = {
    onNotify: notifyAssignedMembers,
    shifts: transformedShifts,
    shiftRoles: shiftRolesForUI,
    shiftTypes: shiftTypesList,
    campServices: campServices.map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.nav_label || s.name,
      has_shifts: s.has_shifts && s.is_active,
    })),
    onCreate: createShiftType,
    onUpdate: updateShiftType,
    onDelete: deleteShiftType,
    eventStartDate: eventStartDate ?? undefined,
    eventEndDate: eventEndDate ?? undefined,
    onClearDay: clearShiftsForDate,
    onCopyDay: copyShiftDay,
    onBulkCreate: bulkCreateShifts,
  } satisfies Omit<SecondaryActionsProps, "className">;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>

        <div className="flex flex-wrap gap-2">
          <CreateShiftDialog
            shiftTypes={shiftTypesList}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            actions={shiftDialogActions}
          />

          <SecondaryActions {...secondaryActionsProps} className="hidden flex-wrap gap-2 md:flex" />

          <div className="dropdown dropdown-end md:hidden">
            <Button variant="outline" size="sm" tabIndex={0} aria-label="More shift actions">
              More
            </Button>
            <div className="dropdown-content z-10 mt-1 rounded-box bg-base-100 p-2 shadow">
              <SecondaryActions {...secondaryActionsProps} className="flex flex-col gap-1" />
            </div>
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

      <div className="tabs tabs-boxed w-fit">
        <a href="/admin/shifts?view=planner" className={`tab ${view === "planner" ? "tab-active" : ""}`}>
          Day Planner
        </a>
        <a href="/admin/shifts?view=calendar" className={`tab ${view === "calendar" ? "tab-active" : ""}`}>
          Calendar
        </a>
      </div>

      <Card noPadding>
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
            currentUserId={userId}
            focusShiftId={focusShiftId}
          />
        ) : (
          <ShiftSpreadsheetView
            shifts={transformedShifts}
            shiftRoles={shiftRolesForUI}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            importantDates={importantDatesList}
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
            currentUserId={userId}
          />
        )}
      </Card>
    </div>
  );
}
