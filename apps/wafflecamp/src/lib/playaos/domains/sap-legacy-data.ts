import type { SapGridMember } from "@/app/(portal)/admin/sap/sap-arrival-grid";
import type { SapTableAssignment } from "@/app/(portal)/admin/sap/sap-assignments-table";
import type { DayAllocation } from "@/app/(portal)/admin/sap/sap-day-allocations";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";

interface SapAllocation {
  year: number;
  total_allocated: number;
  notes: string | null;
}

interface AvailableSapMember {
  id: string;
  name: string;
  email: string;
}

interface AvailableSapDay {
  date: string;
  remaining: number;
}

interface SupabaseLoadError {
  code?: string;
  message: string;
}

export interface AdminSapPageData {
  currentYear: number;
  allocation: SapAllocation | null;
  dayAllocationData: DayAllocation[];
  hasDayAllocations: boolean;
  totalAllocated: number;
  assignedCount: number;
  remaining: number;
  availableDays: AvailableSapDay[];
  unassignedMembers: AvailableSapMember[];
  gridMembers: SapGridMember[];
  gridDates: string[];
  tableAssignments: SapTableAssignment[];
}

function throwSapLoadError(error: SupabaseLoadError, action: string): never {
  logError(error, { action });
  throw new Error(`Failed to load SAP data: ${error.message}`);
}

export async function getAdminSapPageData(): Promise<AdminSapPageData> {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);

  const currentYear = new Date().getFullYear();

  const { data: allocation, error: allocationError } = await supabase
    .from("sap_allocations")
    .select("*")
    .eq("year", currentYear)
    .maybeSingle();

  if (allocationError) {
    throwSapLoadError(allocationError, "adminSapLoadAllocation");
  }

  // biome-ignore lint/suspicious/noExplicitAny: sap_day_allocations not yet in generated types
  const { data: rawDayAllocations, error: dayAllocationsError } = await (supabase as any)
    .from("sap_day_allocations")
    .select("*")
    .eq("year", currentYear)
    .order("access_date");

  if (dayAllocationsError) {
    throwSapLoadError(dayAllocationsError, "adminSapLoadDayAllocations");
  }

  const dayAllocations =
    (rawDayAllocations as Array<{
      id: string;
      year: number;
      access_date: string;
      slots_available: number;
      notes: string | null;
    }>) ?? [];

  const { data: rawAssignments, error: assignmentsError } = await supabase
    .from("sap_assignments")
    .select(`
      id,
      user_id,
      year,
      sap_number,
      vehicle_description,
      license_plate,
      arrival_date,
      notes,
      profile:profiles!user_id(id, name, email)
    `)
    .eq("year", currentYear)
    .order("created_at");

  if (assignmentsError) {
    throwSapLoadError(assignmentsError, "adminSapLoadAssignments");
  }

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

  const assignmentUserIds = rawAssignmentsCast.map((a) => a.profile?.id ?? a.user_id);
  const { data: assignmentCampYears, error: assignmentCampYearsError } =
    assignmentUserIds.length > 0
      ? await supabase
          .from("member_camp_years")
          .select("user_id, build_arrival_date")
          .eq("year", currentYear)
          .in("user_id", assignmentUserIds)
      : { data: [], error: null };

  if (assignmentCampYearsError) {
    throwSapLoadError(assignmentCampYearsError, "adminSapLoadAssignmentCampYears");
  }

  const buildArrivalMap = new Map((assignmentCampYears ?? []).map((cy) => [cy.user_id, cy.build_arrival_date]));

  const assignments = rawAssignmentsCast.map((a) => ({
    ...a,
    profile: a.profile ? { ...a.profile, build_arrival_date: buildArrivalMap.get(a.profile.id) ?? null } : null,
  }));

  const assignedPerDay = new Map<string, number>();
  for (const assignment of assignments) {
    if (assignment.arrival_date) {
      assignedPerDay.set(assignment.arrival_date, (assignedPerDay.get(assignment.arrival_date) ?? 0) + 1);
    }
  }

  const dayAllocationData = dayAllocations.map((dayAllocation) => ({
    id: dayAllocation.id,
    accessDate: dayAllocation.access_date,
    slotsAvailable: dayAllocation.slots_available,
    assignedCount: assignedPerDay.get(dayAllocation.access_date) ?? 0,
    remaining: dayAllocation.slots_available - (assignedPerDay.get(dayAllocation.access_date) ?? 0),
    notes: dayAllocation.notes,
  }));

  const hasDayAllocations = dayAllocations.length > 0;
  const totalFromDays = dayAllocations.reduce((sum, dayAllocation) => sum + dayAllocation.slots_available, 0);
  const totalAllocated = hasDayAllocations ? totalFromDays : (allocation?.total_allocated ?? 0);
  const assignedCount = assignments.length;
  const remaining = totalAllocated - assignedCount;

  const availableDays = dayAllocationData
    .filter((dayAllocation) => dayAllocation.remaining > 0)
    .map((dayAllocation) => ({ date: dayAllocation.accessDate, remaining: dayAllocation.remaining }));

  const assignedUserIds = assignments.map((assignment) => assignment.user_id);
  const assignedUserIdSet = new Set(assignedUserIds);
  const { data: availableMembers, error: availableMembersError } = await supabase
    .from("profiles")
    .select("id, name, email")
    .or("status.eq.active,role.eq.member,role.eq.admin")
    .order("name");

  if (availableMembersError) {
    throwSapLoadError(availableMembersError, "adminSapLoadAvailableMembers");
  }

  const unassignedMembers = (availableMembers?.filter((member) => !assignedUserIdSet.has(member.id)) ?? []).map(
    (member) => ({
      ...member,
      name: member.name ?? "Unknown",
    }),
  );

  const { data: buildCampYears, error: buildCampYearsError } = await supabase
    .from("member_camp_years")
    .select("user_id, build_arrival_date")
    .eq("year", currentYear)
    .not("build_arrival_date", "is", null)
    .order("build_arrival_date");

  if (buildCampYearsError) {
    throwSapLoadError(buildCampYearsError, "adminSapLoadBuildCampYears");
  }

  const buildUserIds = buildCampYears?.map((campYear) => campYear.user_id) ?? [];
  const buildDateMap = new Map(
    (buildCampYears ?? []).map((campYear) => [campYear.user_id, campYear.build_arrival_date]),
  );

  const { data: buildProfiles, error: buildProfilesError } =
    buildUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, email")
          .eq("status", "active")
          .in("id", buildUserIds)
          .order("name")
      : { data: [], error: null };

  if (buildProfilesError) {
    throwSapLoadError(buildProfilesError, "adminSapLoadBuildProfiles");
  }

  const buildWeekMembers = (buildProfiles ?? [])
    .map((profile) => ({
      ...profile,
      build_arrival_date: buildDateMap.get(profile.id) ?? null,
    }))
    .sort(
      (a, b) =>
        (a.build_arrival_date ?? "").localeCompare(b.build_arrival_date ?? "") ||
        (a.name ?? "").localeCompare(b.name ?? ""),
    );

  const sapAssignmentMap = new Map(
    assignments.map((assignment) => [assignment.profile?.id ?? assignment.user_id, assignment]),
  );
  const gridMembersMap = new Map<string, SapGridMember>();

  for (const member of buildWeekMembers ?? []) {
    const sap = sapAssignmentMap.get(member.id);
    gridMembersMap.set(member.id, {
      id: member.id,
      name: member.name ?? "Unknown",
      email: member.email,
      buildArrivalDate: member.build_arrival_date,
      sapStatus: sap ? "allocated" : "needs",
      sapArrivalDate: sap?.arrival_date ?? null,
      vehicleDescription: sap?.vehicle_description ?? null,
    });
  }

  for (const assignment of assignments) {
    const id = assignment.profile?.id ?? assignment.user_id;
    if (!gridMembersMap.has(id)) {
      gridMembersMap.set(id, {
        id,
        name: assignment.profile?.name ?? "Unknown",
        email: assignment.profile?.email ?? "",
        buildArrivalDate: null,
        sapStatus: "allocated",
        sapArrivalDate: assignment.arrival_date,
        vehicleDescription: assignment.vehicle_description,
      });
    }
  }

  const gridMembers = Array.from(gridMembersMap.values()).sort((a, b) => {
    const dateA = a.sapArrivalDate || a.buildArrivalDate || "9999";
    const dateB = b.sapArrivalDate || b.buildArrivalDate || "9999";
    return dateA.localeCompare(dateB) || a.name.localeCompare(b.name);
  });

  const allDates = gridMembers
    .map((member) => member.sapArrivalDate || member.buildArrivalDate)
    .filter((d): d is string => d != null);
  const gridDates: string[] = [];
  if (allDates.length > 0) {
    const minDate = new Date(`${allDates[0]}T12:00:00`);
    const maxArrival = new Date(`${allDates[allDates.length - 1]}T12:00:00`);
    const endDate = new Date(maxArrival);
    endDate.setDate(endDate.getDate() + 3);
    for (let date = new Date(minDate); date <= endDate; date.setDate(date.getDate() + 1)) {
      gridDates.push(date.toISOString().split("T")[0]);
    }
  }

  const tableAssignments = assignments.map((assignment) => ({
    id: assignment.id,
    userId: assignment.user_id,
    sapNumber: assignment.sap_number ?? null,
    memberName: assignment.profile?.name ?? "Unknown",
    memberEmail: assignment.profile?.email ?? "",
    vehicleDescription: assignment.vehicle_description,
    licensePlate: assignment.license_plate,
    arrivalDate: assignment.arrival_date,
    memberArrivalDate: assignment.profile?.build_arrival_date ?? null,
    notes: assignment.notes,
  }));

  return {
    currentYear,
    allocation: allocation as SapAllocation | null,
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
  };
}
