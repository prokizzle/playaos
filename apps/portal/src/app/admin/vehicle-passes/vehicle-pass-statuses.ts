import { z } from "zod/v4";

export const VEHICLE_PASS_STATUSES = ["need_pass", "have_pass"] as const;

export type VehiclePassStatus = (typeof VEHICLE_PASS_STATUSES)[number];

export const vehiclePassStatusLabels: Record<VehiclePassStatus, string> = {
  need_pass: "Need Pass",
  have_pass: "Have Pass",
};

export const vehiclePassStatusColors: Record<VehiclePassStatus, string> = {
  need_pass: "badge-error",
  have_pass: "badge-success",
};

export function vehiclePassBadgeClass(status: string | null): string {
  return status ? (vehiclePassStatusColors[status as VehiclePassStatus] ?? "badge-ghost") : "badge-ghost";
}

export function vehiclePassLabel(status: string | null): string {
  return status ? (vehiclePassStatusLabels[status as VehiclePassStatus] ?? status) : "Not Set";
}

// Zod schemas for server-side validation
export const vehiclePassStatusSchema = z.enum(VEHICLE_PASS_STATUSES);
