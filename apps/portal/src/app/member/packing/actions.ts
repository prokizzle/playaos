"use server";

import { PACKING_ITEM_STATUSES, type PackingItemStatusValue } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import {
  createPersonalItem,
  deletePersonalItem,
  isKnownPackingSlug,
  personalItemIdFromSlug,
  setPackingItemStatus,
} from "@playa-os/portal-data/queries/packing";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export type PackingStatus = PackingItemStatusValue;

export async function updateItemStatus(slug: string, status: PackingStatus) {
  return withErrorHandling(
    async () => {
      if (!PACKING_ITEM_STATUSES.includes(status)) {
        throw new ValidationError("Invalid packing status");
      }
      const { supabaseUserId, profileId, orgId } = await requireOrgContext();
      const year = await getActiveCampYear(orgId);
      if (!(await isKnownPackingSlug({ supabaseUserId, orgId, year, slug }))) {
        throw new ValidationError("Unknown packing item");
      }
      if (!(await setPackingItemStatus(supabaseUserId, slug, year, status))) {
        throw new NotFoundError("Packing item");
      }
      invalidate.memberPacking();
      track(profileId, EVENTS.PACKING_ITEM_UPDATED, { itemId: slug, status });
    },
    { action: "updateItemStatus" },
  );
}

export async function addCustomItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { supabaseUserId, profileId } = await requireOrgContext();

      const name = formData.get("name") as string;
      const category = formData.get("category") as string;
      const notes = (formData.get("notes") as string) || null;

      if (!name?.trim()) throw new ValidationError("Name is required");
      if (!category?.trim()) throw new ValidationError("Category is required");

      await createPersonalItem(supabaseUserId, {
        name: name.trim(),
        category: category.trim(),
        notes,
      });

      invalidate.memberPacking();
      track(profileId, EVENTS.CUSTOM_PACKING_ITEM_ADDED, { category: category.trim() });
    },
    { action: "addCustomItem" },
  );
}

export async function deleteCustomItem(slug: string) {
  return withErrorHandling(
    async () => {
      const { supabaseUserId, profileId } = await requireOrgContext();
      const id = personalItemIdFromSlug(slug);
      if (!id) throw new ValidationError("Only personal items can be deleted");

      await deletePersonalItem(supabaseUserId, id);
      invalidate.memberPacking();
      track(profileId, EVENTS.CUSTOM_PACKING_ITEM_DELETED, { itemId: slug });
    },
    { action: "deleteCustomItem" },
  );
}
