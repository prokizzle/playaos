import { dbAdmin } from "@playa-os/db/client";
import { inventoryItems, profiles, shoppingItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { listActiveEventParticipantIds } from "@/lib/active-event-participants";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import {
  addShoppingItem,
  convertToInventoryItem,
  deleteShoppingItem,
  toggleShoppingItem,
  updateShoppingItem,
} from "./actions";
import type { ShoppingItem, ShoppingStatus } from "./shopping.types";
import { ShoppingList } from "./shopping-list";
import { shoppingScopeCondition } from "./shopping-scope";

export default async function AdminShoppingPage() {
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">Shopping List</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/shopping" feature="the shopping list" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const scopeToken = eventScopeToken(scope);

  const assigneeProfiles = alias(profiles, "shopping_assignee_profiles");

  const [items, admins, recentlyPurchased] = await Promise.all([
    dbAdmin
      .select({
        id: shoppingItems.id,
        title: shoppingItems.title,
        quantity: shoppingItems.quantity,
        unitCost: shoppingItems.unitCost,
        store: shoppingItems.store,
        notes: shoppingItems.notes,
        status: shoppingItems.status,
        assigneeId: shoppingItems.assigneeId,
        assigneeName: assigneeProfiles.name,
        team: shoppingItems.team,
        dueDate: shoppingItems.dueDate,
        inventoryItemId: shoppingItems.inventoryItemId,
      })
      .from(shoppingItems)
      .leftJoin(
        assigneeProfiles,
        and(eq(shoppingItems.assigneeId, assigneeProfiles.id), eq(assigneeProfiles.orgId, orgId)),
      )
      .where(and(eq(shoppingItems.orgId, orgId), shoppingScopeCondition(scope)))
      .orderBy(asc(shoppingItems.createdAt)),
    dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)))
      .orderBy(asc(profiles.name)),
    dbAdmin
      .select({ id: inventoryItems.id, name: inventoryItems.name })
      .from(inventoryItems)
      .where(eq(inventoryItems.orgId, orgId))
      .orderBy(asc(inventoryItems.name)),
  ]);

  const shoppingItemRows: ShoppingItem[] = items.map((i) => ({
    ...i,
    status: i.status as ShoppingStatus,
    assigneeName: i.assigneeName ?? null,
  }));

  const toBuy = shoppingItemRows.filter((i) => i.status === "open");
  const purchased = shoppingItemRows.filter((i) => i.status === "completed");
  const cancelled = shoppingItemRows.filter((i) => i.status === "cancelled");
  const unlinkedPurchased = purchased.filter((i) => !i.inventoryItemId);

  // An event item can only be assigned to someone taking part in that event.
  const eventParticipants =
    scope.kind === "event"
      ? await listActiveEventParticipantIds(
          orgId,
          scope.event.id,
          admins.map((a) => a.id),
        )
      : null;
  const adminOptions = admins
    .filter((a) => !eventParticipants || eventParticipants.has(a.id))
    .map((a) => ({ ...a, name: a.name ?? "Unknown" }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Shopping List</h1>
        <p className="text-base-content/60">Procurement tracking for {scopeLabel}</p>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{toBuy.length}</div>
            <div className="text-base-content/60 text-sm">To Buy</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">{purchased.length}</div>
            <div className="text-base-content/60 text-sm">Purchased</div>
          </div>
        </div>
        <div className="card border border-neutral/30 bg-neutral/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{cancelled.length}</div>
            <div className="text-base-content/60 text-sm">Cancelled</div>
          </div>
        </div>
      </div>

      <Card noPadding>
        <ShoppingList
          key={scopeToken}
          items={shoppingItemRows}
          admins={adminOptions}
          inventoryItems={recentlyPurchased}
          unlinkedPurchasedCount={unlinkedPurchased.length}
          addAction={addShoppingItem.bind(null, scopeToken)}
          updateAction={updateShoppingItem.bind(null, scopeToken)}
          toggleAction={toggleShoppingItem.bind(null, scopeToken)}
          deleteAction={deleteShoppingItem.bind(null, scopeToken)}
          convertAction={convertToInventoryItem.bind(null, scopeToken)}
        />
      </Card>
    </div>
  );
}
