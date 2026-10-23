import { resolveBackend } from "@/lib/playaos/flag";

import type { SapGridMember } from "./sap-arrival-grid";
import type { SapTableAssignment } from "./sap-assignments-table";
import type { DayAllocation } from "./sap-day-allocations";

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

export async function getAdminSapPageData(): Promise<AdminSapPageData> {
  if (resolveBackend("sap") === "legacy")
    return (await import("@/lib/playaos/domains/sap-legacy-data")).getAdminSapPageData();
  const { requirePlayaosAdmin } = await import("@/lib/playaos/request");
  return (await requirePlayaosAdmin()).sap.getPageData();
}
