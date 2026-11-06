import "server-only";

import { getEventSapSummary, listEventTicketRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

import type { VehiclePassStatus } from "./vehicle-pass-statuses";

export interface VehiclePassMemberRow {
  id: string;
  name: string;
  email: string;
  vehicle_pass_status: VehiclePassStatus | null;
  /** Event rows only: the participation's status and attendance. */
  participation?: { status: string; attendance: string | null };
}

export interface VehiclePassRows {
  members: VehiclePassMemberRow[];
  /** Members still needing a pass: `need_pass` or no status yet. */
  gapCount: number;
  /** Event scope only: the event's vehicle-pass allocation (event_sap_summary). */
  capacity?: { totalAllocated: number; assignedCount: number; remaining: number };
}

const needsPass = (row: VehiclePassMemberRow) =>
  row.vehicle_pass_status === "need_pass" || row.vehicle_pass_status === null;
const byName = (a: VehiclePassMemberRow, b: VehiclePassMemberRow) => a.name.localeCompare(b.name);

async function loadEventRows(orgId: string, eventId: string): Promise<VehiclePassRows> {
  const [rows, summary] = await Promise.all([listEventTicketRows(orgId, eventId), getEventSapSummary(orgId, eventId)]);
  const members = rows
    .map((row) => ({
      id: row.userId,
      name: row.name ?? "",
      email: row.email ?? "",
      vehicle_pass_status: row.vehiclePassStatus,
      participation: { status: row.participationStatus, attendance: row.attendanceResponse },
    }))
    .sort(byName);
  const capacity = summary
    ? { totalAllocated: summary.totalAllocated, assignedCount: summary.assignedCount, remaining: summary.remaining }
    : undefined;
  return { members, gapCount: members.filter(needsPass).length, capacity };
}

async function loadAnnualRows(orgId: string, year: number): Promise<VehiclePassRows> {
  const rows = await dbAdmin
    .select({
      vehiclePassStatus: memberCampYears.vehiclePassStatus,
      profileId: profiles.id,
      profileName: profiles.name,
      profileEmail: profiles.email,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)));
  const members = rows
    .map((row) => ({
      id: row.profileId,
      name: row.profileName ?? "",
      email: row.profileEmail ?? "",
      vehicle_pass_status: row.vehiclePassStatus,
    }))
    .sort(byName);
  return { members, gapCount: members.filter(needsPass).length };
}

/** Vehicle-pass rows for the scope the page rendered (ADR-132). */
export function loadVehiclePassRows(orgId: string, scope: RenderableEventScope): Promise<VehiclePassRows> {
  return scope.kind === "event" ? loadEventRows(orgId, scope.event.id) : loadAnnualRows(orgId, scope.year);
}
