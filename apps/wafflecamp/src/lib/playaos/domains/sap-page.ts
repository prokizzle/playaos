import type { PlayaOSClient } from "@playaos/api-client";

import type { AdminSapPageData } from "@/app/(portal)/admin/sap/data";
import type { SapGridMember } from "@/app/(portal)/admin/sap/sap-arrival-grid";

export async function loadSapPage(client: PlayaOSClient): Promise<AdminSapPageData> {
  const overall = await client.sap.allocation.get();
  const currentYear = overall.year;
  const [days, assigned, roster] = await Promise.all([
    client.sap.dayAllocations.list({ year: currentYear }),
    client.sap.assignments.list({ year: currentYear }),
    client.sap.roster({ year: currentYear }),
  ]);
  const profiles = new Map(roster.map((row) => [row.id, row]));
  const allocation = { year: currentYear, total_allocated: overall.totalAllocated, notes: overall.notes };
  const dayAllocations = days.items.map((row) => ({
    id: row.id,
    year: row.year,
    access_date: row.accessDate,
    slots_available: row.slotsAvailable,
    notes: row.notes,
  }));
  const assignments = assigned.items.map((row) => {
    const member = profiles.get(row.userId);
    return {
      id: row.id,
      user_id: row.userId,
      year: row.year,
      sap_number: row.sapNumber,
      vehicle_description: row.vehicleDescription,
      license_plate: row.licensePlate,
      arrival_date: row.arrivalDate,
      notes: row.notes,
      profile: member
        ? { id: member.id, name: member.name, email: member.email ?? "", build_arrival_date: member.buildArrivalDate }
        : null,
    };
  });
  const assignedIds = new Set(assigned.items.map((row) => row.userId));
  const unassignedMembers = roster
    .filter(
      (row) => !assignedIds.has(row.id) && (row.status === "active" || row.role === "member" || row.role === "admin"),
    )
    .map((row) => ({ id: row.id, name: row.name ?? "Unknown", email: row.email ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const buildWeekMembers = roster
    .filter((row) => row.status === "active" && row.buildArrivalDate !== null)
    .map((row) => ({ id: row.id, name: row.name, email: row.email ?? "", build_arrival_date: row.buildArrivalDate }));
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
  };
}
