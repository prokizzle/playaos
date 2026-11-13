"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ActionError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { globalBackend } from "@/lib/playaos/flag";
import { parseRenderedYear } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

export type PackTransportType = "shipping" | "carrying" | "container";

// Every action's first argument is the camp year the page rendered, bound by the page
// (`action.bind(null, year)`). PlayaOS writes land in that year, re-checked here, never in a year
// re-read at submit: the organizer is year-granular by design, two events in one year share it
// (playa-0i3qp.11.64, .11.140). The legacy backend binds `undefined` and ignores it.

export async function createBin(renderedYear: unknown, formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        const name = formData.get("name");
        if (typeof name !== "string" || !name.trim()) throw new ValidationError("Name is required");
        await domains.packingOrganizer.createBin(name.trim(), parseRenderedYear(renderedYear));
        invalidate.memberPackOrganizer();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const name = formData.get("name") as string;
      const transportType = formData.get("transport_type") as string;

      if (!name?.trim()) throw new ValidationError("Name is required");
      if (!["shipping", "carrying", "container"].includes(transportType)) {
        throw new ValidationError("Invalid transport type");
      }

      const year = new Date().getFullYear();

      // Get current max sort_order for this user/year
      const { data: existingBins } = await supabase
        .from("pack_bins")
        .select("sort_order")
        .eq("user_id", user.id)
        .eq("year", year)
        .order("sort_order", { ascending: false })
        .limit(1);

      const nextSortOrder = (existingBins?.[0]?.sort_order ?? -1) + 1;

      const { error } = await supabase.from("pack_bins").insert({
        user_id: user.id,
        name: name.trim(),
        transport_type: transportType as PackTransportType,
        sort_order: nextSortOrder,
        year,
      });

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.memberPackOrganizer();
      track(user.id, EVENTS.PACK_BIN_CREATED, { name: name.trim(), transportType });
    },
    { action: "createBin" },
  );
}

export async function updateBin(
  renderedYear: unknown,
  binId: string,
  updates: { name?: string; transport_type?: PackTransportType },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        if (updates.transport_type !== undefined)
          throw new ValidationError("Transport methods are unavailable on PlayaOS");
        const year = parseRenderedYear(renderedYear);
        if (updates.name !== undefined) await domains.packingOrganizer.updateBin(binId, updates.name, year);
        invalidate.memberPackOrganizer();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      if (updates.name !== undefined && !updates.name.trim()) {
        throw new ValidationError("Name cannot be empty");
      }

      const updateData: { name?: string; transport_type?: PackTransportType; updated_at: string } = {
        updated_at: new Date().toISOString(),
      };
      if (updates.name !== undefined) updateData.name = updates.name.trim();
      if (updates.transport_type !== undefined) updateData.transport_type = updates.transport_type as PackTransportType;

      const { error } = await supabase.from("pack_bins").update(updateData).eq("id", binId).eq("user_id", user.id);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.memberPackOrganizer();
      track(user.id, EVENTS.PACK_BIN_UPDATED, { binId });
    },
    { action: "updateBin" },
  );
}

export async function deleteBin(renderedYear: unknown, binId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        await domains.packingOrganizer.deleteBin(binId, parseRenderedYear(renderedYear));
        invalidate.memberPackOrganizer();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      // pack_bin_items cascade deletes automatically
      const { error } = await supabase.from("pack_bins").delete().eq("id", binId).eq("user_id", user.id);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.memberPackOrganizer();
      track(user.id, EVENTS.PACK_BIN_DELETED, { binId });
    },
    { action: "deleteBin" },
  );
}

export async function assignItemToBin(
  renderedYear: unknown,
  binId: string,
  itemId: string,
  isCustom: boolean,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        await domains.packingOrganizer.assignItem(binId, itemId, parseRenderedYear(renderedYear));
        invalidate.memberPackOrganizer();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();
      const year = new Date().getFullYear();

      // Verify the bin belongs to this user and matches the current year
      const { data: bin } = await supabase
        .from("pack_bins")
        .select("id, year")
        .eq("id", binId)
        .eq("user_id", user.id)
        .eq("year", year)
        .single();

      if (!bin) throw new NotFoundError("Bin not found");

      // Check if item is already assigned to another bin
      const existingQuery = isCustom
        ? supabase
            .from("pack_bin_items")
            .select("id, bin_id")
            .eq("custom_item_id", itemId)
            .eq("year", year)
            .maybeSingle()
        : supabase.from("pack_bin_items").select("id, bin_id").eq("item_id", itemId).eq("year", year).maybeSingle();

      const { data: existing } = await existingQuery;

      if (existing) {
        // Item already assigned — reassign to this bin
        const { error } = await supabase.from("pack_bin_items").update({ bin_id: binId, year }).eq("id", existing.id);

        if (error) throw new ActionError(error.message, "DATABASE");
      } else {
        const insertData: { bin_id: string; year: number; item_id?: string; custom_item_id?: string } = {
          bin_id: binId,
          year,
        };
        if (isCustom) {
          insertData.custom_item_id = itemId;
        } else {
          insertData.item_id = itemId;
        }

        const { error } = await supabase.from("pack_bin_items").insert(insertData);

        if (error) throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberPackOrganizer();
      track(user.id, EVENTS.PACK_BIN_ITEM_ASSIGNED, { binId, itemId, isCustom });
    },
    { action: "assignItemToBin" },
  );
}

export async function removeItemFromBin(
  renderedYear: unknown,
  binId: string,
  itemId: string,
  isCustom: boolean,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        await domains.packingOrganizer.removeItem(binId, itemId, parseRenderedYear(renderedYear));
        invalidate.memberPackOrganizer();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const query = isCustom
        ? supabase.from("pack_bin_items").delete().eq("bin_id", binId).eq("custom_item_id", itemId)
        : supabase.from("pack_bin_items").delete().eq("bin_id", binId).eq("item_id", itemId);

      // Verify bin ownership via RLS — the delete will fail silently if not owned
      const { error } = await query;
      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.memberPackOrganizer();
      track(user.id, EVENTS.PACK_BIN_ITEM_REMOVED, { binId, itemId, isCustom });
    },
    { action: "removeItemFromBin" },
  );
}
