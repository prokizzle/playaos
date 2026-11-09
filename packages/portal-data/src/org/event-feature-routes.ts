import type { OrgFeature } from "@playa-os/casl/abilities";

/** Every org feature resolved to on or off for one organization and, optionally, one event. */
export type EffectiveEventFeatures = Readonly<Record<OrgFeature, boolean>>;

interface EventFeatureRoute {
  readonly prefix: string;
  readonly feature: OrgFeature;
}

/**
 * Portal routes that belong to one event capability. A route matches its prefix exactly or
 * any path below it. Routes not listed here are ungated: meetings and announcements are
 * generic to every organization, and email content belongs to no single capability.
 *
 * Tickets, early arrival, logistics and RV fees are camp logistics, so they follow
 * ShelterManagement. Bike pages follow BikeRentals (playa-0i3qp.11.21): production checked
 * 2026-11-09, only wafflecamp has bike data and it stores BikeRentals true. VehicleRegistration
 * is still held back: camps store it as false while using the vehicle-pass pages, so gating it
 * would hide pages they rely on. It stays ungated until that stored flag is corrected.
 *
 * Pure data with no database access, so the client nav components can import it.
 */
export const EVENT_FEATURE_ROUTES: readonly EventFeatureRoute[] = [
  { prefix: "/admin/applications", feature: "ApplicationWorkflow" },
  { prefix: "/admin/shelters", feature: "ShelterManagement" },
  { prefix: "/admin/shifts", feature: "ShiftScheduling" },
  { prefix: "/admin/packing-list", feature: "Packing" },
  { prefix: "/admin/kitchen", feature: "KitchenManagement" },
  { prefix: "/admin/inventory", feature: "InventoryManagement" },
  { prefix: "/admin/dues", feature: "DuesPayments" },
  { prefix: "/admin/budget", feature: "BudgetManagement" },
  { prefix: "/admin/vendors", feature: "VendorManagement" },
  { prefix: "/admin/documents", feature: "DocumentManagement" },
  { prefix: "/admin/checkin", feature: "CampCheckin" },
  { prefix: "/admin/tasks", feature: "TasksManagement" },
  { prefix: "/admin/tickets", feature: "ShelterManagement" },
  { prefix: "/admin/sap", feature: "ShelterManagement" },
  { prefix: "/admin/logistics", feature: "ShelterManagement" },
  { prefix: "/admin/bikes", feature: "BikeRentals" },
  { prefix: "/member/shelter", feature: "ShelterManagement" },
  { prefix: "/member/shifts", feature: "ShiftScheduling" },
  { prefix: "/member/documents", feature: "DocumentManagement" },
  { prefix: "/member/pay-dues", feature: "DuesPayments" },
  { prefix: "/member/packing", feature: "Packing" },
  { prefix: "/member/playa", feature: "PlayaResources" },
  { prefix: "/member/pay-rv-fees", feature: "ShelterManagement" },
  { prefix: "/member/bikes", feature: "BikeRentals" },
];

/** The capability a portal path belongs to, or null when the path is ungated. */
export function eventFeatureForPath(pathname: string): OrgFeature | null {
  const route = EVENT_FEATURE_ROUTES.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return route?.feature ?? null;
}

/** Whether a portal path is available under the given effective features. Ungated paths always are. */
export function isPathEnabledForEvent(features: EffectiveEventFeatures, pathname: string): boolean {
  const feature = eventFeatureForPath(pathname);
  return feature === null || features[feature];
}
