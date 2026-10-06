import { z } from "zod/v4";

import { COMMON_STATUS_COLORS, createStatusColor } from "@/lib/status-badge";

export const VEHICLE_PASS_STATUSES = ["need_pass", "have_pass", "not_needed"] as const;

export type VehiclePassStatus = (typeof VEHICLE_PASS_STATUSES)[number];

export const vehiclePassStatusLabels: Record<VehiclePassStatus, string> = {
  need_pass: "Need Pass",
  have_pass: "Have Pass",
  not_needed: "Not Needed",
};

export const vehiclePassStatusColors: Record<VehiclePassStatus, string> = {
  need_pass: "badge-error",
  have_pass: COMMON_STATUS_COLORS.success,
  not_needed: "badge-ghost",
};

const resolveVehiclePassColor = createStatusColor(vehiclePassStatusColors);

export function vehiclePassBadgeClass(status: string | null): string {
  return resolveVehiclePassColor(status);
}

export function vehiclePassLabel(status: string | null): string {
  return status ? (vehiclePassStatusLabels[status as VehiclePassStatus] ?? status) : "Not Set";
}

// Zod schemas for server-side validation
export const vehiclePassStatusSchema = z.enum(VEHICLE_PASS_STATUSES);
