"use server";

import { dbAdmin } from "@playa-os/db/client";
import { campServices } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache/invalidate";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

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
      const { orgId } = await requireAdminContext();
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

      await dbAdmin.insert(campServices).values({
        orgId,
        slug,
        name,
        description,
        sortOrder: Number.isFinite(sort_order) ? sort_order : 0,
        navLabel: nav_label,
        hasShifts: has_shifts,
        hasInventory: has_inventory,
        hasPlanning: has_planning,
        hasTasks: has_tasks,
        isActive: true,
      });
      invalidate.settingsServices();
    },
    { action: "createCampService" },
  );
}

export async function updateCampService(id: string, updates: CampServiceUpdate) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      if (!(await hasAdminRole("operations"))) {
        throw new ForbiddenError("Operations role required to manage camp services.");
      }

      const updateValues = {
        ...(updates.name !== undefined && { name: updates.name }),
        ...(updates.description !== undefined && { description: updates.description }),
        ...(updates.sort_order !== undefined && { sortOrder: updates.sort_order }),
        ...(updates.is_active !== undefined && { isActive: updates.is_active }),
        ...(updates.has_shifts !== undefined && { hasShifts: updates.has_shifts }),
        ...(updates.has_inventory !== undefined && { hasInventory: updates.has_inventory }),
        ...(updates.has_planning !== undefined && { hasPlanning: updates.has_planning }),
        ...(updates.has_tasks !== undefined && { hasTasks: updates.has_tasks }),
        ...(updates.nav_label !== undefined && { navLabel: updates.nav_label }),
      };

      if (Object.keys(updateValues).length === 0) return;

      await dbAdmin
        .update(campServices)
        .set(updateValues)
        .where(and(eq(campServices.id, id), eq(campServices.orgId, orgId)));
      invalidate.settingsServices();
    },
    { action: "updateCampService" },
  );
}

export async function deleteCampService(id: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      if (!(await hasAdminRole("operations"))) {
        throw new ForbiddenError("Operations role required to manage camp services.");
      }
      await dbAdmin.delete(campServices).where(and(eq(campServices.id, id), eq(campServices.orgId, orgId)));
      invalidate.settingsServices();
    },
    { action: "deleteCampService" },
  );
}
