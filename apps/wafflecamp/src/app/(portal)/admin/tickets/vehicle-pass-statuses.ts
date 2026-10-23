export const VEHICLE_PASS_STATUSES = ["have_pass", "need_pass", "not_needed"] as const;
export type VehiclePassStatus = (typeof VEHICLE_PASS_STATUSES)[number];
