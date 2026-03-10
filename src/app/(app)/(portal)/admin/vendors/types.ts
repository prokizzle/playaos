export const SERVICE_TYPES = [
  "power",
  "water",
  "sanitation",
  "waste",
  "rental",
  "food",
  "supplies",
  "entertainment",
  "other",
] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number];

export const serviceTypeLabels: Record<ServiceType, string> = {
  power: "Power/Electric",
  water: "Water",
  sanitation: "Sanitation",
  waste: "Waste Removal",
  rental: "Equipment Rental",
  food: "Food & Supplies",
  supplies: "General Supplies",
  entertainment: "Entertainment",
  other: "Other",
};

export const VENDOR_TYPES = ["contractor", "on_playa"] as const;

export type VendorType = (typeof VENDOR_TYPES)[number];

export const vendorTypeLabels: Record<VendorType, string> = {
  contractor: "Contractor",
  on_playa: "On-Playa",
};

export const paymentStatusColors: Record<string, string> = {
  paid: "badge-success",
  pending: "badge-warning",
  overdue: "badge-error",
  cancelled: "badge-ghost",
};

export interface VendorTableRow {
  id: string;
  name: string;
  vendor_type: string | null;
  service_type: string;
  quote_amount: number | null;
  total_paid: number;
  total_due: number;
  percent_paid: number;
  has_overdue: boolean;
  payment_count: number;
}
