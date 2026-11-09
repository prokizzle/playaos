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
import { getCampServices } from "@playa-os/portal-data/camp-services";
import { loadEventShiftWindow } from "@playa-os/portal-data/shifts/event-window";
import { getShiftRoles } from "@playa-os/portal-data/shifts/roles";
import { shiftScopeWhere } from "@playa-os/portal-data/shifts/scope";
import { getEventDateBounds } from "@playa-os/portal-data/shifts/utils";
import { BulkCreateShiftsDialog } from "@playa-os/portal-ui/admin/bulk-create-shifts-dialog";
import { BulkEditShiftsDialog } from "@playa-os/portal-ui/admin/bulk-edit-shifts-dialog";
import { CreateShiftDialog, type CreateShiftDialogActions } from "@playa-os/portal-ui/admin/create-shift-dialog";
import { ExportShiftsButton } from "@playa-os/portal-ui/admin/export-shifts-button";
import { ManageShiftTypesDialog } from "@playa-os/portal-ui/admin/manage-shift-types-dialog";
import { NotifyMembersButton } from "@playa-os/portal-ui/admin/notify-members-button";
import { ShiftDayPlannerView } from "@playa-os/portal-ui/admin/shift-day-planner-view";
import { ShiftSpreadsheetView } from "@playa-os/portal-ui/admin/shift-spreadsheet-view";
import { Badge, Button, Card } from "@playaos/ui-kit";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken } from "@/lib/request-event-scope";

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
import { getShiftPageScope, SHIFT_OPERATOR_REQUIRED, toShiftScope } from "./shift-scope";

/** A planner action with the rendered scope token already bound. */
type Bound<T> = T extends (scopeToken: string, ...args: infer A) => infer R ? (...args: A) => R : never;

interface SecondaryActionsProps {
  className?: string;
  onNotify: Bound<typeof notifyAssignedMembers>;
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
  onClearDay: Bound<typeof clearShiftsForDate>;
  onCopyDay: Bound<typeof copyShiftDay>;
  onBulkCreate: Bound<typeof bulkCreateShifts>;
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

/**
 * Shift-date bounds for an event scope: the event's operational window. A read with no
 * transaction, so the window's share locks last only for this statement. An undated event has no
 * bounds.
 */
async function eventShiftBounds(orgId: string, eventId: string): Promise<{ start: string | null; end: string | null }> {
  const window = await loadEventShiftWindow(dbAdmin, orgId, eventId);
  return { start: window?.startDate ?? null, end: window?.endDate ?? null };
}

export default async function AdminShiftsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; focus?: string }>;
}) {
  const params = await searchParams;
  const view = params.view ?? "planner";
  const focusShiftId = params.focus?.trim() || undefined;
  const page = await getShiftPageScope();
  if (!page) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>
        <Card>
          <p className="text-base-content/60">{SHIFT_OPERATOR_REQUIRED} to manage shifts.</p>
        </Card>
      </div>
    );
  }
  const { orgId, userId, scope } = page;
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // The feature guard checks the scope the page reads, so an event's override applies too.
  await requireEventFeatureInScope("ShiftScheduling", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/shifts" feature="shift scheduling" />
      </div>
    );
  }
  const shiftScope = toShiftScope(scope);
  // An archived event is shown read-only: no mutation is rendered, and every write action refuses.
  // ADR-132: an archived event loads read-only; every write action re-resolves with write access
  // and is refused centrally, so this flag only hides controls.
  const readOnly = scope.kind === "event" && scope.event.status === "archived";
  const token = eventScopeToken(scope);

  const allImportantDates = await dbAdmin
    .select({
      date: importantDates.date,
      endDate: importantDates.endDate,
      title: importantDates.title,
      category: importantDates.category,
    })
    .from(importantDates)
    .where(
      and(
        scope.kind === "event"
          ? eq(importantDates.eventId, scope.event.id)
          : and(eq(importantDates.year, scope.year), isNull(importantDates.eventId)),
        eq(importantDates.orgId, orgId),
      ),
    )
    .orderBy(asc(importantDates.date));

  // An event's shift bounds are its canonical operational window (main dates plus setup/teardown
  // phases, ADR-128) — the same window createShift and bulkCreateShifts enforce. Important dates
  // only annotate it. The annual path keeps deriving bounds from its "event" important dates;
  // multi-day rows store their last day in end_date, so a single "Gate Opens" row (date=Aug 30,
  // end_date=Sep 7) does not cap shifts at Aug 30.
  const { start: eventStartDate, end: eventEndDate } =
    scope.kind === "event" ? await eventShiftBounds(orgId, scope.event.id) : getEventDateBounds(allImportantDates);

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
    .where(and(shiftScopeWhere(shiftScope), eq(shifts.orgId, orgId)))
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
    create: createShift.bind(null, token),
  };
  const bound = {
    fetchRoster: fetchRosterWithQuotas.bind(null, token),
    fetchAvailableMembers: getAvailableMembersForShift.bind(null, token),
    fetchAvailableShelters: getAvailableSheltersForShift.bind(null, token),
    onRemoveSignup: removeShiftSignup.bind(null, token),
    onAssignMember: assignUserToShift.bind(null, token),
    onAssignShelter: assignShelterToShift.bind(null, token),
    onDeleteShift: deleteShift.bind(null, token),
    onUpdateShift: updateShift.bind(null, token),
    onUpdateRole: updateSignupRole.bind(null, token),
  };

  const secondaryActionsProps = {
    onNotify: notifyAssignedMembers.bind(null, token),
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
    onClearDay: clearShiftsForDate.bind(null, token),
    onCopyDay: copyShiftDay.bind(null, token),
    onBulkCreate: bulkCreateShifts.bind(null, token),
  } satisfies Omit<SecondaryActionsProps, "className">;

  return (
    <div key={token} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>

        {readOnly ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">Archived · read-only</Badge>
            <ExportShiftsButton shifts={transformedShifts} shiftRoles={shiftRolesForUI} />
          </div>
        ) : (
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
        )}
      </div>

      {!eventStartDate && scope.kind === "event" && (
        <p className="text-base-content/60 text-sm">
          This event has no dates yet. Set its start and end dates to constrain the calendar.
        </p>
      )}
      {!eventStartDate && scope.kind !== "event" && (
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

      {/* Keyed by scope: the spreadsheet seeds useState from its rows, so an event switch must
          remount it rather than keep the previous event's rows behind new event-bound handlers. */}
      <Card noPadding key={token}>
        {readOnly ? (
          <ShiftSpreadsheetView
            readOnly
            shifts={transformedShifts}
            shiftRoles={shiftRolesForUI}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            importantDates={importantDatesList}
            fetchRoster={bound.fetchRoster}
            memberTags={memberTagsMap}
            currentUserId={userId}
          />
        ) : view === "planner" ? (
          <ShiftDayPlannerView
            shifts={transformedShifts}
            shiftRoles={shiftRolesForUI}
            fetchRoster={bound.fetchRoster}
            onRemoveSignup={bound.onRemoveSignup}
            onAssignMember={bound.onAssignMember}
            onDeleteShift={bound.onDeleteShift}
            onUpdateShift={bound.onUpdateShift}
            onUpdateRole={bound.onUpdateRole}
            fetchAvailableMembers={bound.fetchAvailableMembers}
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
            onRemoveSignup={bound.onRemoveSignup}
            onAssignMember={bound.onAssignMember}
            onDeleteShift={bound.onDeleteShift}
            onUpdateShift={bound.onUpdateShift}
            onUpdateRole={bound.onUpdateRole}
            fetchAvailableMembers={bound.fetchAvailableMembers}
            fetchAvailableShelters={bound.fetchAvailableShelters}
            onAssignShelter={bound.onAssignShelter}
            fetchRoster={bound.fetchRoster}
            memberTags={memberTagsMap}
            currentUserId={userId}
          />
        )}
      </Card>
    </div>
  );
}
