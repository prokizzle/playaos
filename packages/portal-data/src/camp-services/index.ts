/**
 * Configurable camp (public) services. Data lives in camp_services table.
 * Services can have shift coverage, inventory, planning tools, and tasks;
 * shift_types, inventory_items, and tasks can optionally link via service_id.
 *
 * NOTE: camp_services table does not yet have an org_id column and is not
 * in the Drizzle schema. Queries use dbAdmin.execute (raw SQL) until the table
 * is migrated with multi-tenant support.
 */

import { unstable_cache } from "next/cache";

import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";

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

async function fetchCampServicesUncached(activeOnly = false): Promise<CampService[]> {
  try {
    const result = await dbAdmin.execute(
      activeOnly
        ? sql`SELECT id, slug, name, description, sort_order, is_active, has_shifts, has_inventory, has_planning, has_tasks, nav_label, created_at, updated_at FROM camp_services WHERE is_active = true ORDER BY sort_order ASC`
        : sql`SELECT id, slug, name, description, sort_order, is_active, has_shifts, has_inventory, has_planning, has_tasks, nav_label, created_at, updated_at FROM camp_services ORDER BY sort_order ASC`,
    );
    return (result ?? []) as unknown as CampService[];
  } catch {
    return [];
  }
}

/** Cached list of all camp services (for admin). */
export async function getCampServices(activeOnly = false): Promise<CampService[]> {
  return unstable_cache(() => fetchCampServicesUncached(activeOnly), [...CACHE_KEY, activeOnly ? "active" : "all"], {
    revalidate: CACHE_TTL,
  })();
}

/** Single service by slug. */
export async function getCampServiceBySlug(slug: string): Promise<CampService | null> {
  const services = await getCampServices(false);
  return services.find((s) => s.slug === slug) ?? null;
}

/** Single service by id. */
export async function getCampServiceById(id: string): Promise<CampService | null> {
  const services = await getCampServices(false);
  return services.find((s) => s.id === id) ?? null;
}

/** Services that have at least one of the features enabled (for nav or filtering). */
export function getServicesWithFeature(
  services: CampService[],
  feature: "has_shifts" | "has_inventory" | "has_planning" | "has_tasks",
): CampService[] {
  return services.filter((s) => s.is_active && s[feature]);
}
