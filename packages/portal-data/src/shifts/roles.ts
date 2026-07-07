/**
 * Configurable shift roles. Data lives in shift_roles table; this module
 * provides fetching and formatting so UI and emails use labels from DB.
 *
 * NOTE: shift_roles table is not yet in the Drizzle schema. Queries use
 * dbAdmin.execute (raw SQL) until the table is migrated with multi-tenant support.
 */

import { unstable_cache } from "next/cache";

import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";

export interface ShiftRole {
  id: string;
  slug: string;
  label: string;
  role_group: "waffle" | "camp" | "general";
  is_lead_role: boolean;
  sort_order: number;
}

const CACHE_KEY = ["shift_roles"];
const CACHE_TTL = 60; // 1 min; roles are edited rarely

async function fetchShiftRolesUncached(): Promise<ShiftRole[]> {
  try {
    const result = await dbAdmin.execute(
      sql`SELECT id, slug, label, role_group, is_lead_role, sort_order FROM shift_roles ORDER BY sort_order ASC`,
    );
    const rows = (result ?? []) as unknown as ShiftRole[];
    if (!rows.length) return getFallbackRoles();
    return rows;
  } catch {
    return getFallbackRoles();
  }
}

/** Cached list of shift roles for dropdowns and formatting. */
export async function getShiftRoles(): Promise<ShiftRole[]> {
  return unstable_cache(fetchShiftRolesUncached, CACHE_KEY, { revalidate: CACHE_TTL })();
}

/** Format a role slug to display label. Uses DB roles when available; falls back to slug. */
export async function formatRoleLabel(slug: string | null | undefined): Promise<string> {
  if (!slug) return "";
  const roles = await getShiftRoles();
  const r = roles.find((x) => x.slug === slug);
  return r?.label ?? slug;
}

/** Synchronous formatter for when you already have roles in hand (e.g. from props). */
export function formatRoleLabelFromList(slug: string | null | undefined, roles: ShiftRole[]): string {
  if (!slug) return "";
  const r = roles.find((x) => x.slug === slug);
  return r?.label ?? slug;
}

/** Lead role slugs (for "has lead" checks). From DB when available. */
export async function getLeadRoleSlugs(): Promise<string[]> {
  const roles = await getShiftRoles();
  return roles.filter((r) => r.is_lead_role).map((r) => r.slug);
}

/** Fallback when shift_roles table doesn't exist yet (pre-migration) or query fails. */
function getFallbackRoles(): ShiftRole[] {
  return [
    { id: "", slug: "volunteer", label: "Volunteer", role_group: "waffle", is_lead_role: false, sort_order: 0 },
    { id: "", slug: "lead", label: "Lead", role_group: "waffle", is_lead_role: true, sort_order: 1 },
    { id: "", slug: "grill_master", label: "Grill Master", role_group: "waffle", is_lead_role: false, sort_order: 2 },
    { id: "", slug: "batter_maker", label: "Batter Maker", role_group: "waffle", is_lead_role: false, sort_order: 3 },
    { id: "", slug: "fluffer", label: "Fluffer", role_group: "waffle", is_lead_role: false, sort_order: 4 },
    { id: "", slug: "water", label: "Water", role_group: "camp", is_lead_role: false, sort_order: 10 },
    { id: "", slug: "pump_trucks", label: "Pump Trucks", role_group: "camp", is_lead_role: false, sort_order: 11 },
    { id: "", slug: "placement", label: "Placement", role_group: "camp", is_lead_role: false, sort_order: 12 },
    { id: "", slug: "power_hookup", label: "Power Hookup", role_group: "camp", is_lead_role: false, sort_order: 13 },
    { id: "", slug: "burn_barrel", label: "Burn Barrel", role_group: "camp", is_lead_role: false, sort_order: 14 },
    {
      id: "",
      slug: "compost_recycling",
      label: "Compost/Recycling",
      role_group: "camp",
      is_lead_role: false,
      sort_order: 15,
    },
  ];
}
