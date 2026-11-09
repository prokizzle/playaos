"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { requireUUID } from "@playa-os/portal-data/contracts";
import * as shopping from "@playa-os/portal-data/shopping/writers";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventRowScopeOf } from "@/lib/event-row-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

function parseOptionalInt(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? n : null;
}

function parseOptionalCost(value: FormDataEntryValue | null): string | null {
  if (value == null || value === "") return null;
  const n = Number.parseFloat(String(value));
  return Number.isFinite(n) && n >= 0 ? n.toString() : null;
}

function parseTeam(value: FormDataEntryValue | null): shopping.ShoppingTeam | null {
  if (value == null || value === "") return null;
  const team = String(value) as shopping.ShoppingTeam;
  if (!shopping.SHOPPING_TEAMS.includes(team)) throw new ValidationError(`Invalid team: ${team}`);
  return team;
}

/**
 * Admit the caller and re-authorize the scope the page rendered (ADR-132). The page binds
 * `scopeToken`; it is never re-read from the event cookie, so a tab that switched events since
 * render still writes to the event its form showed.
 */
async function requireShoppingScope(scopeToken: unknown) {
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await resolveRenderedEventScope(
    delegatedScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, scope };
}

export async function addShoppingItem(scopeToken: unknown, formData: FormData) {
  const title = (formData.get("title") as string | null)?.trim();

  return withErrorHandling(
    async () => {
      if (!title) throw new Error("Title is required");
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      // The year is the rendered scope's, never the server clock's.
      await shopping.addShoppingItem(orgId, eventRowScopeOf(scope), title);
      invalidate.adminShopping();
    },
    { action: "addShoppingItem" },
  );
}

export async function updateShoppingItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");

      const title = (formData.get("title") as string | null)?.trim();
      if (!title) throw new Error("Title is required");
      const assigneeId = (formData.get("assigneeId") as string) || null;
      if (assigneeId) requireUUID(assigneeId, "assigneeId");

      await shopping.updateShoppingItem(orgId, eventRowScopeOf(scope), itemId, {
        title,
        quantity: parseOptionalInt(formData.get("quantity")),
        unitCost: parseOptionalCost(formData.get("unitCost")),
        store: (formData.get("store") as string) || null,
        notes: (formData.get("notes") as string) || null,
        assigneeId,
        team: parseTeam(formData.get("team")),
        dueDate: (formData.get("dueDate") as string) || null,
      });

      invalidate.adminShopping();
    },
    { action: "updateShoppingItem", extra: { itemId } },
  );
}

export async function toggleShoppingItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;
  const completed = formData.get("completed") === "true";

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");
      await shopping.toggleShoppingItem(orgId, eventRowScopeOf(scope), itemId, completed);
      invalidate.adminShopping();
    },
    { action: "toggleShoppingItem", extra: { itemId, completed } },
  );
}

export async function deleteShoppingItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");
      await shopping.deleteShoppingItem(orgId, eventRowScopeOf(scope), itemId);
      invalidate.adminShopping();
    },
    { action: "deleteShoppingItem", extra: { itemId } },
  );
}

function existingInventoryId(formData: FormData): string | null {
  const id = (formData.get("existingInventoryItemId") as string) || null;
  if (id) requireUUID(id, "existingInventoryItemId");
  return id;
}

/** Convert a shopping item from the shopping page, limited to the scope that page rendered. */
export async function convertToInventoryItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");
      await shopping.convertShoppingItemInScope(orgId, eventRowScopeOf(scope), itemId, existingInventoryId(formData));
      invalidate.adminShopping();
      invalidate.adminInventory();
    },
    { action: "convertToInventoryItem", extra: { itemId } },
  );
}

/**
 * Convert a shopping item from the org-wide inventory page. That page lists every purchased,
 * unlinked item in the org regardless of event, because inventory is org-level stock, so this is
 * scoped to the org only. It writes inventory, so it takes the same operations gate as the kitchen
 * inventory actions.
 * Intentionally allowed on archived events: stock reconciliation (see playa-0i3qp.11.2.32 decisions).
 */
export async function convertPurchasedItemToInventory(formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      if (!(await hasAdminRole("operations"))) throw new ForbiddenError("Operations role required.");
      requireUUID(itemId, "itemId");
      await shopping.convertPurchasedShoppingItem(orgId, itemId, existingInventoryId(formData));
      invalidate.adminShopping();
      invalidate.adminInventory();
    },
    { action: "convertPurchasedItemToInventory", extra: { itemId } },
  );
}
