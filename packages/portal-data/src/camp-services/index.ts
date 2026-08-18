/**
 * Configurable camp services. Data lives in camp_services (PLA-1032 / ADR-079).
 * Shift types, inventory items, and tasks can optionally link via service_id.
 */

import { unstable_cache } from "next/cache";

import { dbAdmin } from "@playa-os/db/client";
import { campServices } from "@playa-os/db/schema";
import { and, asc, eq } from "drizzle-orm";

export interface CampService {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  has_shifts: boolean;
  has_inventory: boolean;
  has_planning: boolean;
  has_tasks: boolean;
  nav_label: string | null;
  created_at?: string;
  updated_at?: string;
}

const CACHE_KEY = ["camp_services"] as const;
const CACHE_TTL = 60;

function toCampService(row: {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  hasShifts: boolean;
  hasInventory: boolean;
  hasPlanning: boolean;
  hasTasks: boolean;
  navLabel: string | null;
  createdAt: string;
  updatedAt: string;
}): CampService {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    sort_order: row.sortOrder,
    is_active: row.isActive,
    has_shifts: row.hasShifts,
    has_inventory: row.hasInventory,
    has_planning: row.hasPlanning,
    has_tasks: row.hasTasks,
    nav_label: row.navLabel,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function fetchCampServicesUncached(orgId: string, activeOnly: boolean): Promise<CampService[]> {
  const rows = await dbAdmin
    .select({
      id: campServices.id,
      slug: campServices.slug,
      name: campServices.name,
      description: campServices.description,
      sortOrder: campServices.sortOrder,
      isActive: campServices.isActive,
      hasShifts: campServices.hasShifts,
      hasInventory: campServices.hasInventory,
      hasPlanning: campServices.hasPlanning,
      hasTasks: campServices.hasTasks,
      navLabel: campServices.navLabel,
      createdAt: campServices.createdAt,
      updatedAt: campServices.updatedAt,
    })
    .from(campServices)
    .where(
      activeOnly ? and(eq(campServices.orgId, orgId), eq(campServices.isActive, true)) : eq(campServices.orgId, orgId),
    )
    .orderBy(asc(campServices.sortOrder));

  return rows.map(toCampService);
}

/** Cached list of camp services for one org. */
export async function getCampServices(orgId: string, activeOnly = false): Promise<CampService[]> {
  return unstable_cache(
    () => fetchCampServicesUncached(orgId, activeOnly),
    [...CACHE_KEY, orgId, activeOnly ? "active" : "all"],
    {
      revalidate: CACHE_TTL,
    },
  )();
}

/** Single service by slug within an org. */
export async function getCampServiceBySlug(orgId: string, slug: string): Promise<CampService | null> {
  const services = await getCampServices(orgId, false);
  return services.find((s) => s.slug === slug) ?? null;
}

/** Single service by id within an org. */
export async function getCampServiceById(orgId: string, id: string): Promise<CampService | null> {
  const services = await getCampServices(orgId, false);
  return services.find((s) => s.id === id) ?? null;
}

/** Active services that have a given capability enabled (picker / filter). */
export function getServicesWithFeature(
  services: CampService[],
  feature: "has_shifts" | "has_inventory" | "has_planning" | "has_tasks",
): CampService[] {
  return services.filter((s) => s.is_active && s[feature]);
}
