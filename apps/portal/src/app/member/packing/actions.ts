"use server";

import { PACKING_ITEM_STATUSES, type PackingItemStatusValue } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import {
  createPersonalItem,
  deletePersonalItem,
  isKnownPackingSlug,
  personalItemIdFromSlug,
  setPackingItemStatus,
  unpackAllForYear,
} from "@playa-os/portal-data/queries/packing";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { packingShelterScope } from "@/lib/packing-shelter-scope";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

export type PackingStatus = PackingItemStatusValue;

/**
 * Checklist status is keyed by year (ADR-071), so the rendered scope token is re-authorized and its
 * year, never the clock or a fresh selection, decides which year's status row is written (ADR-132).
 */
export async function updateItemStatus(scopeToken: string, slug: string, status: PackingStatus) {
  return withErrorHandling(
    async () => {
      if (!PACKING_ITEM_STATUSES.includes(status)) {
        throw new ValidationError("Invalid packing status");
      }
      const { supabaseUserId, profileId, orgId, role } = await requireOrgContext();
      const scope = await resolveRenderedEventScope(
        { orgId, profileId, role },
        scopeToken,
        "mutate_own",
        // Explicit write access: the guard must prove these never open an archived event (ADR-132).
        { ...MEMBER_EVENT_OPTIONS, access: "write" },
      );
      const { year } = scope;
      // The same shelter scope as the page that rendered the item, so the check sees the same list.
      if (
        !(await isKnownPackingSlug({ supabaseUserId, orgId, year, shelterScope: packingShelterScope(scope), slug }))
      ) {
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

/**
 * "Unpack everything for the next event" (playa-0i3qp.11.64). Personal packing is per year and
 * shared by every event and camp that year (ADR-071), so this resets the year the rendered scope
 * token names, re-authorized as a write: packed items go back to have and leave their bags. The year
 * comes from the token, never the clock. Other statuses and member notes are untouched.
 */
export async function unpackEverything(scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { supabaseUserId, profileId, orgId, role } = await requireOrgContext();
      const { year } = await resolveRenderedEventScope({ orgId, profileId, role }, scopeToken, "mutate_own", {
        ...MEMBER_EVENT_OPTIONS,
        access: "write",
      });
      const result = await unpackAllForYear(supabaseUserId, year);
      invalidate.memberPacking();
      return { ...result, year };
    },
    { action: "unpackEverything" },
  );
}

/** Personal items have no year, org or event, so they need no event scope. */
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
