"use server";

import { dbAdmin } from "@playa-os/db/client";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache/invalidate";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { sql } from "drizzle-orm";

export type CampServiceUpdate = {
  name?: string;
  description?: string | null;
  sort_order?: number;
  is_active?: boolean;
  has_shifts?: boolean;
  has_inventory?: boolean;
  has_planning?: boolean;
  has_tasks?: boolean;
  nav_label?: string | null;
};

function slugFromName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "service"
  );
}

export async function createCampService(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();
      if (!(await hasAdminRole("operations"))) {
        throw new ForbiddenError("Operations role required to manage camp services.");
      }
      const name = (formData.get("name") as string)?.trim();
      if (!name) throw new ValidationError("Name is required");

      const slug = (formData.get("slug") as string)?.trim() || slugFromName(name);
      const description = (formData.get("description") as string)?.trim() || null;
      const sort_order = parseInt((formData.get("sort_order") as string) || "0", 10);
      const nav_label = (formData.get("nav_label") as string)?.trim() || null;
      const has_shifts = formData.get("has_shifts") === "on";
      const has_inventory = formData.get("has_inventory") === "on";
      const has_planning = formData.get("has_planning") === "on";
      const has_tasks = formData.get("has_tasks") === "on";

      await dbAdmin.execute(sql`
        INSERT INTO camp_services (slug, name, description, sort_order, nav_label, has_shifts, has_inventory, has_planning, has_tasks, is_active)
        VALUES (${slug}, ${name}, ${description}, ${sort_order}, ${nav_label}, ${has_shifts}, ${has_inventory}, ${has_planning}, ${has_tasks}, true)
      `);
      invalidate.settingsServices();
    },
    { action: "createCampService" },
  );
}

export async function updateCampService(id: string, updates: CampServiceUpdate) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();
      if (!(await hasAdminRole("operations"))) {
        throw new ForbiddenError("Operations role required to manage camp services.");
      }
      // Build update using sql template to safely handle dynamic fields
      const parts: ReturnType<typeof sql>[] = [];

      if (updates.name !== undefined) parts.push(sql`name = ${updates.name}`);
      if (updates.description !== undefined) parts.push(sql`description = ${updates.description}`);
      if (updates.sort_order !== undefined) parts.push(sql`sort_order = ${updates.sort_order}`);
      if (updates.is_active !== undefined) parts.push(sql`is_active = ${updates.is_active}`);
      if (updates.has_shifts !== undefined) parts.push(sql`has_shifts = ${updates.has_shifts}`);
      if (updates.has_inventory !== undefined) parts.push(sql`has_inventory = ${updates.has_inventory}`);
      if (updates.has_planning !== undefined) parts.push(sql`has_planning = ${updates.has_planning}`);
      if (updates.has_tasks !== undefined) parts.push(sql`has_tasks = ${updates.has_tasks}`);
      if (updates.nav_label !== undefined) parts.push(sql`nav_label = ${updates.nav_label}`);

      if (parts.length === 0) return;

      // Join parts with commas using sql.join
      const setClause = sql.join(parts, sql`, `);

      await dbAdmin.execute(sql`UPDATE camp_services SET ${setClause}, updated_at = NOW() WHERE id = ${id}`);
      invalidate.settingsServices();
    },
    { action: "updateCampService" },
  );
}

export async function deleteCampService(id: string) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();
      if (!(await hasAdminRole("operations"))) {
        throw new ForbiddenError("Operations role required to manage camp services.");
      }
      await dbAdmin.execute(sql`DELETE FROM camp_services WHERE id = ${id}`);
      invalidate.settingsServices();
    },
    { action: "deleteCampService" },
  );
}
